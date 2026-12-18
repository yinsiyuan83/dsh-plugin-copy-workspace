# dsh-plugin-copy-workspace

English | [中文](README.zh.md)

Two session actions for DeepSeek Harness: copy a session into another workspace, and mark a session for deletion (removed from disk the next time DSH starts).

## What it does

- Adds "Copy to workspace…" to a session row's "…" menu. Pick a target workspace, the completed history goes along as a new session. The original stays untouched.
- The copy's title becomes "原题（副本）", so the two are easy to tell apart.
- Adds a "×" to the session row on hover. Confirming archives the session immediately and writes its id to a pending list; the next DSH start deletes the directory.
- Adds a trash button at the sidebar foot, next to Settings. It opens the pending queue: title, workspace, file size. Each row offers "恢复" (restore), which asks for confirmation before removing the id from the queue and unarchiving the session.
- All actions go through plugin-owned HTTP routes (`/api/plugin/copy-workspace/copy`, `/delete`, `/pending`, `/uncancel`). No command events in the session log, no reordering of the source row.
- Ships a `copy_session_to_workspace` tool so the agent can do the same.

### Attachment reclaim

Deleting a session also reclaims attachments under `~/.dsh/attachments/v1/objects/...` that no remaining session references anymore:

1. every remaining session log is scanned for attachment content hashes;
2. unexpired records in `~/.dsh/llm-deepseek/files-v3.json` also count as references (the server can still reuse those uploads);
3. only objects referenced by neither are deleted. If any log is unreadable or the index is malformed, the whole round is skipped — better to under-delete than to break an image;
4. objects uploaded within the last hour are left alone; emptied hash buckets are removed too.

It runs after a startup cleanup removed at least one session, or when the previous sweep is more than a day old (at most once a day). The scan reads all session logs (about 60 MB here, ~4 s, in the background at startup).

## Install

Published on npm: [`dsh-plugin-copy-workspace`](https://www.npmjs.com/package/dsh-plugin-copy-workspace).

Install it from the DSH plugin manager by package name, or manually:

```bash
npm i dsh-plugin-copy-workspace
```

Then add one row to the profile's `cordis.patch.yml`:

```yaml
- insert:
    - id: copy-workspace
      name: 'dsh-plugin-copy-workspace'
```

Restart once. After that, front-end changes show up on page refresh; host changes still need a restart.

## Why copy instead of move

A session's workspace is fixed by the working directory recorded when it was created. That directory is also the write-sandbox boundary, the on-disk location of the log, and the scope for cross-session queries. There is no "move" operation because moving would change the permission boundary of a transcript that already happened.

This plugin sidesteps that by creating a new session: the history is carried over as a seed, and the new session's directory is the target workspace. The id changes, and absolute paths inside the old history stay as they were.

## Known limits

- Old absolute paths are preserved; a path mentioned in the conversation does not follow the new workspace.
- Each copy starts a live agent that stays in memory until restart.
- Deletion is permanent and only runs at startup; a session still alive at that moment is skipped until the next start.
- Only the last completed turn is copied.
- Attachment reclaim is conservative: it skips a round when a log can't be read, keeps uploads the DeepSeek index can still reuse, and leaves objects younger than an hour.

## Layout

```
lib/index.js      host: copy, delete marking, startup cleanup, HTTP routes, tool
client/client.js  page: menu row, row "×", confirm dialog (plain React, no build)
test/             npm test: host routes/copy/cleanup with a fake ctx, dialog flows with a fake React
cordis.patch.yml  plugin row
locale/           display metadata
icon.svg          plugin icon
```

Run `npm test` after changing anything (no DSH needed).
