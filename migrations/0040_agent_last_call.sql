-- When an agent was last heard from (TCK-147), each written at most once a minute by worker/mcp.ts: an agent's last MCP
-- call, and its assignee's last MCP call that named the issue.
ALTER TABLE users ADD COLUMN last_call_at TEXT;
ALTER TABLE issues ADD COLUMN agent_call_at TEXT;
