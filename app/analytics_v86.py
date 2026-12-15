"""BINO SIGNAL v86. Administrative aggregate analytics and safe PDF/XLSX reports.
No schema changes; legacy records and accounts stay unchanged.
All calculations are based on the selected issue creation cohort.
"""
from __future__ import annotations

import io
import math
import re
from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta, timezone
from html import escape
from xml.sax.saxutils import escape as xml_escape
from zipfile import ZipFile, ZIP_DEFLATED

from fastapi import Depends, HTTPException, Query, Request
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .main import (app, get_db, current_staff, Staff, Issue, IssueEvent, IssueFeedback,
                   BrigadeIssueMember, CATEGORY_IDS, CATEGORIES as ALL_CATEGORIES, check_rate)
# Smart features import this module only after they are loaded in main.py.
# Import their model lazily inside the request handler to avoid circular imports.

STATES = {'NEW':'Yangi','REVIEWING':'Ko\u2018rib chiqilmoqda','FORWARDED':'Biriktirilgan',
          'IN_PROGRESS':'Jarayonda','PENDING_REVIEW':'Tekshiruvda','RESOLVED':'Hal qilingan',
          'REJECTED':'Rad etilgan'}
CATEGORIES = {'roads':'Yo\u2018llar','lights':'Yoritish','waste':'Chiqindi','pipes':'Quvurlar',
              'parks':'Obodonlashtirish','traffic':'Yo\u2018l belgilari','cold_water':'Sovuq suv',
              'hot_water':'Issiq suv','electricity':'Elektr','internet':'Internet',
              'heating':'Isitish','lift':'Lift','building':'Bino','other':'Boshqa'}
MAX_DAYS = 366
MAX_ISSUES = 20000


from .utc_utils import as_utc


def resolve_range(days:int, start:str|None, end:str|None):
    local_today = (datetime.now(timezone.utc) + timedelta(hours=5)).date()
    if bool(start) != bool(end):
        raise HTTPException(422, 'Boshlanish va tugash sanasini birgalikda kiriting')
    if start:
        try:
            first,last = date.fromisoformat(start),date.fromisoformat(end)
        except (TypeError,ValueError):
            raise HTTPException(422, 'Sana YYYY-MM-DD formatida bo\u2018lishi kerak')
    else:
        if days not in (1,7,30,90,365):
            raise HTTPException(422, 'Davr: 1, 7, 30, 90 yoki 365 kun')
        first,last = local_today-timedelta(days=days-1),local_today
    if last < first or (last-first).days >= MAX_DAYS or last > local_today:
        raise HTTPException(422, 'Davr noto\u2018g\u2018ri yoki 366 kundan oshgan')
    # SQLite legacy timestamps are stored as naive UTC values.
    begin_utc = datetime.combine(first,time.min) - timedelta(hours=5)
    end_utc = datetime.combine(last+timedelta(days=1),time.min)-timedelta(hours=5)
    return first,last,begin_utc,end_utc


def area_from_address(address):
    """Only trusted textual neighborhood names; never fabricate building locations."""
    address = (address or '').casefold()
    match = re.search(r'(?<!\d)(\d{1,2})\s*(?:-?\s*)(?:mikrorayon|mikrorayoni|mkr|m-?r|микрорайон|мкр)',address)
    if not match:
        match = re.search(r'(?:mikrorayon|mikrorayoni|mkr|m-?r|микрорайон|мкр)\s*[№#-]?\s*(\d{1,2})(?!\d)',address)
    return f'{int(match.group(1))}-mikrorayon' if match else 'Hudud aniqlanmagan'


def build_analytics(db:Session,first:date,last:date,begin_utc:datetime,end_utc:datetime,category:str=""):
    query=select(Issue).where(Issue.created_at>=begin_utc,Issue.created_at<end_utc).order_by(Issue.id).limit(MAX_ISSUES+1)
    if category:
        query=query.where(Issue.category==category)
    issues=list(db.scalars(query))
    truncated=len(issues)>MAX_ISSUES
    issues=issues[:MAX_ISSUES]
    now=datetime.now(timezone.utc)
    ids=[item.id for item in issues]
    by_id={issue.id:issue for issue in issues}
    resolved_events={}
    ratings={}
    policies={}
    crew=defaultdict(set)
    from .smart_features import SmartIssuePolicy
    # chunk under SQLite's parameter limit (some installations still cap IN at 999)
    for pos in range(0,len(ids),400):
        slice_ids=ids[pos:pos+400]
        if not slice_ids:continue
        for issue_id,created in db.execute(select(IssueEvent.issue_id,IssueEvent.created_at).where(
                IssueEvent.issue_id.in_(slice_ids),IssueEvent.status=='RESOLVED').order_by(IssueEvent.created_at)):
            resolved_events[issue_id]=as_utc(created)  # latest resolution event
        for issue_id,stars in db.execute(select(IssueFeedback.issue_id,IssueFeedback.stars).where(
                IssueFeedback.issue_id.in_(slice_ids))):
            if stars is not None and 1<=stars<=5:
                ratings[issue_id]=stars
        for policy in db.scalars(select(SmartIssuePolicy).where(SmartIssuePolicy.issue_id.in_(slice_ids))):
            policies[policy.issue_id]=policy
        for issue_id,staff_id in db.execute(select(BrigadeIssueMember.issue_id,BrigadeIssueMember.staff_id).where(
                BrigadeIssueMember.issue_id.in_(slice_ids))):
            crew[issue_id].add(staff_id)
    workers=list(db.scalars(select(Staff).where(Staff.role=='worker').order_by(Staff.id)))
    worker_data={w.id:{'id':w.id,'name':w.display_name or w.username,'active':bool(w.is_active),
                  'assigned':0,'resolved':0,'open':0,'overdue':0,'mean_hours':None,'rating_count':0,
                  'average_stars':None,'on_time':0,'sla_count':0,'_hours':[],'_stars':[]} for w in workers}
    counts=Counter();cats=Counter();areas=defaultdict(lambda:Counter());daily=defaultdict(lambda:Counter())
    durations=[];all_scores=[];overdue=[];unmeasured=0;on_time=0;sla_done_count=0
    for issue in issues:
        counts[issue.status]+=1
        cats[issue.category]+=1
        area=area_from_address(issue.address)
        region=areas[area]
        region['total']+=1
        if issue.status=='RESOLVED':region['resolved']+=1
        if issue.status in ('IN_PROGRESS','PENDING_REVIEW'):region['progress']+=1
        created=as_utc(issue.created_at)
        if created:
            key=(created+timedelta(hours=5)).date().isoformat()
            daily[key]['created']+=1
        resolved=resolved_events.get(issue.id) if issue.status=='RESOLVED' else None
        duration=None
        if resolved and created and resolved>=created:
            duration=round((resolved-created).total_seconds()/3600,2)
            durations.append(duration)
            done_key=(resolved+timedelta(hours=5)).date().isoformat()
            if first.isoformat()<=done_key<=last.isoformat():daily[done_key]['resolved']+=1
        elif issue.status=='RESOLVED':unmeasured+=1
        policy=policies.get(issue.id)
        due=as_utc(policy.due_at) if policy and policy.due_at else None
        late=bool(due and issue.status not in ('RESOLVED','REJECTED') and due<now)
        if late:
            region['overdue']+=1
            overdue.append({'id':issue.id,'code':issue.code,'category':issue.category,'address':issue.address[:180],
                            'status':issue.status,'due_at':due.isoformat(),
                            'overdue_hours':round((now-due).total_seconds()/3600,1),
                            'assigned_to':issue.assigned_to})
        finished_in_time=bool(due and resolved and resolved<=due)
        if due and resolved:
            sla_done_count+=1
            if finished_in_time:on_time+=1
        rating=ratings.get(issue.id) if issue.status=='RESOLVED' else None
        if rating:all_scores.append(rating)
        assigned={issue.assigned_to} if issue.assigned_to else set()
        assigned.update(crew[issue.id])
        for worker_id in assigned:
            w=worker_data.get(worker_id)
            if w is None:continue
            w['assigned']+=1
            w['resolved']+=int(issue.status=='RESOLVED')
            w['open']+=int(issue.status not in ('RESOLVED','REJECTED'))
            w['overdue']+=int(late)
            if duration is not None:w['_hours'].append(duration)
            if rating:w['_stars'].append(rating)
            if due and resolved:
                w['sla_count']+=1
                w['on_time']+=int(finished_in_time)
    for w in worker_data.values():
        h,s=w.pop('_hours'),w.pop('_stars')
        w['mean_hours']=round(sum(h)/len(h),1) if h else None
        w['rating_count']=len(s)
        w['average_stars']=round(sum(s)/len(s),2) if s else None
    axis=[]
    for j in range((last-first).days+1):
        d=(first+timedelta(days=j)).isoformat()
        axis.append({'date':d,'created':daily[d]['created'],'resolved':daily[d]['resolved']})
    areas_sorted=[{'name':name,**dict(vals)} for name,vals in areas.items()]
    for item in areas_sorted:
        for k in ('resolved','progress','overdue'):item.setdefault(k,0)
    areas_sorted.sort(key=lambda x:(-x['total'],x['name']))
    worker_sorted=sorted(worker_data.values(),key=lambda x:(-x['resolved'],x['name']))
    return {'period':{'start':first.isoformat(),'end':last.isoformat(),'days':(last-first).days+1,'category':category},
        'summary':{'total':len(issues),'resolved':counts['RESOLVED'],
                   'active':sum(counts[k] for k in ('NEW','REVIEWING','FORWARDED','IN_PROGRESS','PENDING_REVIEW')),
                   'rejected':counts['REJECTED'],'overdue':len(overdue),
                   'resolution_rate':round(100*counts['RESOLVED']/len(issues),1) if issues else 0.0,
                   'mean_resolution_hours':round(sum(durations)/len(durations),1) if durations else None,
                   'measured_resolutions':len(durations),'unmeasured_resolutions':unmeasured,
                   'average_stars':round(sum(all_scores)/len(all_scores),2) if all_scores else None,
                   'ratings_count':len(all_scores),
                   'sla_on_time_percent':round(100*on_time/sla_done_count,1) if sla_done_count else None,
                   'sla_measured':sla_done_count},
        'status':[{'status':s,'label':STATES.get(s,s),'count':counts[s]} for s in STATES],
        'categories':[{'category':k,'label':CATEGORIES.get(k,k),'count':c} for k,c in cats.most_common()],
        'areas':areas_sorted,'workers':worker_sorted,'daily':axis,
        'overdue':sorted(overdue,key=lambda x:-x['overdue_hours']),
        'ratings_distribution':{str(i):all_scores.count(i) for i in range(1,6)},
        'available_categories':[{'category':row[0],'label':CATEGORIES.get(row[0],row[0])} for row in ALL_CATEGORIES],
        'sample_limited':truncated,
        'methodology':('Davrda yaratilgan murojaatlar kohortasi; holatlar joriy paytdan olinadi. '
            'Bajarish muddati RESOLVED hodisasi qayd etilgan ishlardagina o\u2018lchanadi. '
            'Kechikishlar faqat muddati belgilangan va ochiq ishlarga tegishli. '
            'Xodimlar bo\u2018yicha natijalar joriy biriktirish va brigada a\u2019zolariga yoziladi, '
            'individual ayb yoki xizmat sifati reytingi emas. '
            'Hududlar faqat yozilgan manzildan olinadi, koordinatalardan taxmin qilinmaydi.')}


def get_payload(request,days,start,end,category,staff,db):
    if staff.role!='admin':raise HTTPException(403,'Faqat administrator uchun')
    check_rate(request,'admin_analytics_v86',35,60)
    if category and category not in CATEGORY_IDS:
        raise HTTPException(422,'Muammo turi noto\u2018g\u2018ri')
    return build_analytics(db,*resolve_range(days,start,end),category=category)


@app.get('/api/staff/admin/analytics-pro')
def analytics_v86(request:Request,days:int=Query(default=30,ge=1,le=365),
        start:str|None=None,end:str|None=None,category:str="",staff:Staff=Depends(current_staff),db:Session=Depends(get_db)):
    return get_payload(request,days,start,end,category,staff,db)


def export_sections(payload):
    summ=payload['summary']
    return [
        ('Umumiy', [['Ko\u2018rsatkich','Qiymat'],
            ['Davr boshi',payload['period']['start']],['Davr oxiri',payload['period']['end']],
            ['Muammo turi',CATEGORIES.get(payload['period']['category'],'Barchasi') if payload['period']['category'] else 'Barchasi'],
            ['Jami murojaatlar',summ['total']],['Hal qilingan',summ['resolved']],
            ['Jarayonda/ochiq',summ['active']],['Muddati o\u2018tgan (ochiq)',summ['overdue']],
            ['Hal qilingan (%)',summ['resolution_rate']],['O\u2018rtacha vaqt (soat)',summ['mean_resolution_hours'] or '—'],
            ['O\u2018lchangan vazifalar',summ['measured_resolutions']],['Baholar soni',summ['ratings_count']],
            ['O\u2018rtacha baho',summ['average_stars'] or '—'],['Eslatma',payload['methodology']]]),
        ('Xodimlar', [['Xodim','Biriktirilgan','Yakunlangan','Ochiq','Kechikkan','O\u2018rtacha soat','Baho soni','O\u2018rtacha baho']]+[
            [w['name'],w['assigned'],w['resolved'],w['open'],w['overdue'],w['mean_hours'] or '—',
             w['rating_count'],w['average_stars'] or '—'] for w in payload['workers']]),
        ('Muammolar', [['Muammo turi','Soni']]+[[r['label'],r['count']] for r in payload['categories']]),
        ('Hududlar', [['Mikrorayon','Jami','Yakunlangan','Jarayonda','Kechikkan']]+[
             [r['name'],r['total'],r['resolved'],r['progress'],r['overdue']] for r in payload['areas']]),
        ('Kechikkan', [['Murojaat kodi','Manzil','Muammo turi','Holat','Muddat (UTC)','Kechikish (soat)']]+[
            [i['code'],i['address'],CATEGORIES.get(i['category'],i['category']),
             STATES.get(i['status'],i['status']),i['due_at'],i['overdue_hours']] for i in payload['overdue']]),
        ('Baholar', [['Yulduz','Soni']]+[[n,payload['ratings_distribution'][str(n)]] for n in range(1,6)]),
    ]


def xlsx_bytes(sections):
    """Small XLSX (ISO/ECMA OOXML) generated using stdlib, no runtime Excel dependency.
    All user values stored in inlineStr cells: not executable formulas.
    """
    def xl_col(n):
        s=''
        while n:
            n,r=divmod(n-1,26);s=chr(65+r)+s
        return s
    def clean(value):
        if value is None:return '—'
        return ''.join(ch for ch in str(value) if ch in '\t\n\r' or ord(ch)>=32)[:30000]
    def row_xml(values,rownum):
        cells=[]
        for col,value in enumerate(values,1):
            if isinstance(value,(int,float)) and not isinstance(value,bool) and math.isfinite(value):
                cells.append(f'<c r="{xl_col(col)}{rownum}" s="{1 if rownum==1 else 2}"><v>{value}</v></c>')
            else:
                s=xml_escape(clean(value),{'"':'&quot;'})
                cells.append(f'<c r="{xl_col(col)}{rownum}" s="{1 if rownum==1 else 0}" t="inlineStr"><is><t>{s}</t></is></c>')
        return '<row r="'+str(rownum)+'">'+''.join(cells)+'</row>'
    out=io.BytesIO()
    with ZipFile(out,'w',ZIP_DEFLATED) as z:
        types=['<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
          '<Default Extension="xml" ContentType="application/xml"/>',
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
          '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>']
        wb_sheets=[]; rels=[]
        for idx,(title,rows) in enumerate(sections,1):
            name=xml_escape(title)
            wb_sheets.append(f'<sheet name="{name}" sheetId="{idx}" r:id="rId{idx}"/>')
            rels.append(f'<Relationship Id="rId{idx}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{idx}.xml"/>')
            types.append(f'<Override PartName="/xl/worksheets/sheet{idx}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>')
            colcount=max(map(len,rows),default=1)
            last=f'{xl_col(colcount)}{max(len(rows),1)}'
            data=''.join(row_xml(row,i) for i,row in enumerate(rows,1))
            widths=''.join(f'<col min="{n}" max="{n}" width="{36 if n==1 else 22}" customWidth="1"/>' for n in range(1,colcount+1))
            sheet=(f'<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                   f'<dimension ref="A1:{last}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
                   f'<cols>{widths}</cols><sheetData>{data}</sheetData><autoFilter ref="A1:{last}"/></worksheet>')
            z.writestr(f'xl/worksheets/sheet{idx}.xml',sheet)
        types.append('</Types>');z.writestr('[Content_Types].xml',''.join(types))
        z.writestr('_rels/.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        z.writestr('xl/_rels/workbook.xml.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+''.join(rels)+'<Relationship Id="rId999" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
        z.writestr('xl/workbook.xml','<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+''.join(wb_sheets)+'</sheets></workbook>')
        z.writestr('xl/styles.xml','<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF243449"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>')
    return out.getvalue()


def pdf_bytes(payload):
    try:
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import getSampleStyleSheet,ParagraphStyle
        from reportlab.lib.enums import TA_CENTER
        from reportlab.platypus import SimpleDocTemplate,Paragraph,Spacer,Table,TableStyle,PageBreak
        from reportlab.pdfbase import pdfmetrics
        from reportlab.pdfbase.ttfonts import TTFont
    except ImportError:
        raise HTTPException(503,'PDF uchun reportlab o\u2018rnatilishi kerak')
    from pathlib import Path
    import os
    fonts=[Path(os.environ.get('BINO_REPORT_FONT','')),Path('C:/Windows/Fonts/arial.ttf'),
            Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')]
    bold=[Path('C:/Windows/Fonts/arialbd.ttf'),Path('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf')]
    font='Helvetica';font_bold='Helvetica-Bold'
    for f in fonts:
        if f.is_file():
            pdfmetrics.registerFont(TTFont('BinoFont86',str(f)));font='BinoFont86';break
    for f in bold:
        if f.is_file():
            pdfmetrics.registerFont(TTFont('BinoBold86',str(f)));font_bold='BinoBold86';break
    out=io.BytesIO(); doc=SimpleDocTemplate(out,pagesize=A4,rightMargin=42,leftMargin=42,topMargin=46,bottomMargin=48)
    styles=getSampleStyleSheet(); styles.add(ParagraphStyle(name='BinoTitle',fontName=font_bold,fontSize=19,leading=23,spaceAfter=15,textColor=colors.HexColor('#19344e')))
    styles.add(ParagraphStyle(name='BinoHead',fontName=font_bold,fontSize=12,leading=16,spaceBefore=12,spaceAfter=7))
    styles.add(ParagraphStyle(name='BinoCell',fontName=font,fontSize=8.1,leading=11))
    styles.add(ParagraphStyle(name='BinoCellWhite',fontName=font_bold,fontSize=8,leading=11,textColor=colors.white))
    styles.add(ParagraphStyle(name='BinoSmall',fontName=font,fontSize=9,leading=13))
    def P(x,header=False): return Paragraph(escape(str(x if x is not None else '—')),styles['BinoCellWhite' if header else 'BinoCell'])
    story=[Paragraph('BINO SIGNAL — ADMIN ANALYTICS PRO',styles['BinoTitle']),
           Paragraph(f"Davr: {payload['period']['start']} — {payload['period']['end']}",styles['BinoSmall']),Spacer(1,12)]
    for title,rows in export_sections(payload):
        story.append(Paragraph(escape(title),styles['BinoHead']))
        # A4 portrait: keep tables to max 6 columns; long rows wrap, allow page split.
        if title=='Kechikkan' and len(rows)>50:rows=rows[:51]
        table_data=[[P(x,header=(idx==0)) for x in row] for idx,row in enumerate(rows)]
        if not table_data:continue
        ncol=max(map(len,rows))
        available=510.0
        if ncol==2: widths=[200,available-200]
        else: widths=[available/ncol]*ncol
        table=Table(table_data,colWidths=widths,repeatRows=1,hAlign='LEFT')
        table.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#243449')),
             ('TEXTCOLOR',(0,0),(-1,0),colors.white),('BACKGROUND',(0,1),(-1,-1),colors.HexColor('#f0f4f8')),
             ('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,colors.HexColor('#f3f6fa')]),
             ('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),6),
             ('RIGHTPADDING',(0,0),(-1,-1),6),('TOPPADDING',(0,0),(-1,-1),6),('BOTTOMPADDING',(0,0),(-1,-1),6)]))
        story.append(table)
    def footer(canvas,doc):
        canvas.setFont(font,8);canvas.setFillColor(colors.HexColor('#64748b'))
        canvas.drawRightString(A4[0]-42,25,f'BINO SIGNAL  ·  {doc.page}')
    doc.build(story,onFirstPage=footer,onLaterPages=footer)
    return out.getvalue()


@app.get('/api/staff/admin/analytics-pro/export')
def analytics_v86_export(request:Request,fmt:str=Query(default='xlsx',pattern='^(pdf|xlsx)$'),
        days:int=Query(default=30,ge=1,le=365),start:str|None=None,end:str|None=None,category:str="",
        staff:Staff=Depends(current_staff),db:Session=Depends(get_db)):
    payload=get_payload(request,days,start,end,category,staff,db)
    if payload['sample_limited']:
        raise HTTPException(422,'Hisobot juda katta: kichikroq davrni tanlang')
    raw=pdf_bytes(payload) if fmt=='pdf' else xlsx_bytes(export_sections(payload))
    content_type='application/pdf' if fmt=='pdf' else 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    filename=f"bino_analytics_{payload['period']['start']}_{payload['period']['end']}.{fmt}"
    return Response(raw,media_type=content_type,headers={
        'Content-Disposition':f'attachment; filename="{filename}"',
        'Cache-Control':'no-store, private', 'X-Content-Type-Options':'nosniff'})
