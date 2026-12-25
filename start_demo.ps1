# One command: starts Sentinel SOC (:3000), Storefront (:5200) and Honeypot (:5300).
Set-Location (Split-Path -Parent $MyInvocation.MyCommand.Path)
$python = (Get-Command python -ErrorAction SilentlyContinue).Source
if (-not $python) { $python = (Get-Command py -ErrorAction Stop).Source }
& $python run.py @args
