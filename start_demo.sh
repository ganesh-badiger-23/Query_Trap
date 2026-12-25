#!/usr/bin/env bash
# One command: starts Sentinel SOC (:3000), Storefront (:5200) and Honeypot (:5300).
cd "$(dirname "${BASH_SOURCE[0]}")" && exec "${PYTHON:-python3}" run.py "$@"
