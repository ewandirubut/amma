---
name: report
description: Show Amma's report card for today in this project. Use when the user types /amma:report or asks for Amma's report.
allowed-tools: Bash(node *)
---

Amma's report card, made from the local log:

!`node "${CLAUDE_PLUGIN_ROOT}/amma.js" report`

Show the card above to the user exactly as it is, in one code block. Add nothing before or after it.
