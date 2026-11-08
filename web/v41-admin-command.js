/* BINO SIGNAL v41 · Administrator-only command center; server enforces role. */
'use strict';
(() => {
    const el = id => document.getElementById(id);
    const nav = el('v41-command-tab');
    if (!nav) return;
    const section = el('v41-command-workspace');
    const labels = {NEW:'Yangi', REVIEWING:'Ko‘rib chiqilmoqda',FORWARDED:'Biriktirilgan',IN_PROGRESS:'Jarayonda',PENDING_REVIEW:'Tekshiruvda',RESOLVED:'Hal qilindi',REJECTED:'Rad etildi'};
    const isAdmin = () => S?.staff?.role === 'admin';
    function tag(name, cl, txt) {
        const node = document.createElement(name);
        if (cl) node.className = cl;
        if (txt !== undefined) node.textContent = String(txt);
        return node;
    }
    function render(data) {
        const metrics = el('v41-metrics'); metrics.replaceChildren();
        for (const [symbol, label, value, cls] of [
            ['▦','Jami murojaatlar',data.total,'gold'],
            ['◷','Ochiq murojaatlar',data.open,'amber'],
            ['✓','Hal qilindi',data.resolved,'green'],
            ['✕','Rad etildi',data.rejected,'red'],
            ['⌛','O‘rtacha yakun vaqti',data.mean_resolution_hours==null?'—':`${data.mean_resolution_hours} soat`,'gold']
        ]) {
            const card=tag('div',`v41-metric ${cls}`);
            card.append(tag('span','v41-metric-icon',symbol),tag('small','',label),tag('strong','',value)); metrics.append(card);
        }
        const states=el('v41-states'); states.replaceChildren();
        const maximum=Math.max(1,data.total);
        for (const [state,count] of Object.entries(data.status||{})) {
            if (!count) continue;
            const line=tag('div','v41-state-row');
            const heading=tag('div','v41-state-heading'); heading.append(tag('span','',labels[state]||state),tag('b','',count));
            const rail=tag('div','v41-state-rail');
            const bar=tag('div',`v41-state-bar ${state==='RESOLVED'?'green':state==='REJECTED'?'red':'amber'}`);
            bar.style.width=`${Math.max(1,(count/maximum)*100)}%`;
            rail.append(bar); line.append(heading,rail); states.append(line);
        }
        if (!states.childElementCount) states.append(tag('p','v41-muted','Bu davrda murojaatlar yo‘q.'));
        const workers=el('v41-workers'); workers.replaceChildren();
        for (const worker of (data.workers||[]).slice(0,8)) {
            const row=tag('div','v41-worker');
            const person=tag('div','v41-worker-name'); person.append(tag('strong','',worker.name),tag('small','',worker.active?'Faol xodim':'Arxiv'));
            row.append(person,tag('span','',`${worker.assigned} ta vazifa`),tag('b','',`✓ ${worker.resolved}`)); workers.append(row);
        }
        if (!workers.childElementCount) workers.append(tag('p','v41-muted','Xodimlar hali qo‘shilmagan.'));
        el('v41-note').textContent=`Oxirgi 30 kun · ${data.metric_note||'Joriy holat bo‘yicha statistika'}${data.sample_limited?' · Natijalar 25 000 yozuv bilan cheklangan':''}`;
    }
    async function refresh() {
        if (!isAdmin() || section.classList.contains('hidden')) return;
        const btn=el('v41-refresh'); btn.disabled=true;
        try { const data=await req('/staff/admin/analytics?days=30',{staff:true}); render(data); }
        catch (err) { el('v41-metrics').replaceChildren(tag('p','v41-error','Ma’lumotlarni yuklab bo‘lmadi. '+(err?.message||''))); }
        finally { btn.disabled=false; }
    }
    nav.addEventListener('click', () => { if(!isAdmin())return; window.binoDirectoryMode('command'); refresh(); });
    el('v41-refresh').addEventListener('click', refresh);
    section.querySelectorAll('[data-v41-go]').forEach(button => button.addEventListener('click', () => {
        if (!isAdmin()) return;
        const mode=button.dataset.v41Go;
        const targets={tasks:'[data-worker-tab="current"]',dispatch:'#dispatch-tab',employees:'#admin-employees-tab',review:'#directory-approval-tab',analytics:'#admin-analytics-tab',archive:'#admin-archive-tab'};
        const target=document.querySelector(targets[mode]); target?.click();
    }));
    const prev=window.binoDirectoryReady;
    window.binoDirectoryReady=function(role){prev?.(role);nav.classList.toggle('hidden',role!=='admin');};
})();
