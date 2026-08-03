#!/usr/bin/env bash
# Hermes MCP launcher for Notulic. Keeps Notulic's credential file scoped to this process.
set -euo pipefail
cd /home/ubuntu/.hermes/integrations/notulic-core
exec node dist/core/mcp.js
