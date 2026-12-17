#!/usr/bin/env bash
# Read-only checks from AWS CloudShell in the instance region.
set -euo pipefail
export AWS_PAGER=''
ip=${1:?Supply the EC2 private IPv4 address}
host=bino-signal.duckdns.org
groups=$(aws ec2 describe-instances --filters "Name=private-ip-address,Values=$ip" Name=instance-state-name,Values=running --query 'Reservations[].Instances[].SecurityGroups[].GroupId' --output json)
mapfile -t ids < <(jq -r '.[]' <<<"$groups")
if (( ${#ids[@]} == 0 )); then echo 'No matching instance. Check AWS region.'; exit 1; fi
echo 'Public ingress (protocol and ports)'
aws ec2 describe-security-groups --group-ids "${ids[@]}" --output json |
    jq -c '[.SecurityGroups[].IpPermissions[] | select(any(.IpRanges[]?; .CidrIp=="0.0.0.0/0") or any(.Ipv6Ranges[]?; .CidrIpv6=="::/0")) | {IpProtocol,FromPort,ToPort}]'
echo 'Shield Advanced subscription (Standard is separate)'
aws shield get-subscription-state --region us-east-1 --output text || echo 'Shield Advanced unknown'
echo 'CloudFront distributions matching site and attached WAF'
aws cloudfront list-distributions --output json |
    jq --arg h "$host" '[.DistributionList.Items[]? | select(any(.Aliases.Items[]?; .==$h)) | {enabled:.Enabled,waf:((.WebACLId // "")|length>0)}]'
echo 'Regional WAF ACL count only. Attachment is not implied.'
aws wafv2 list-web-acls --scope REGIONAL --query 'length(WebACLs)' --output text
