# herdr-toolkit guide

This guide covers everything herdr-toolkit adds to Herdr, how to use it day to day, every setting, and what to do when something looks wrong.

- [1. Install and remove](#1-install-and-remove)
- [2. A tour of the window](#2-a-tour-of-the-window)
- [3. The side panel](#3-the-side-panel)
- [4. Tabs that name themselves](#4-tabs-that-name-themselves)
- [5. Claude Code context](#5-claude-code-context)
- [6. gcloud login and projects](#6-gcloud-login-and-projects)
- [7. Open in editor](#7-open-in-editor)
- [8. Workflows](#8-workflows)
- [9. Settings](#9-settings)
- [10. Troubleshooting](#10-troubleshooting)
- [11. How it is built](#11-how-it-is-built)

---

## 1. Install and remove

**Requirements**

| Tool | For | Needed? |
|---|---|---|
| Herdr desktop app | everything | yes |
| `git`, `python3` | Files, Changes, the installer | yes |
| `gh`, signed in (`gh auth login`) | PR and Issues panels | for those panels |
| `gcloud` | the gcloud chip (hidden when missing) | optional |
| A Claude Code status line that saves a snapshot | context % on tabs | optional ([§5](#5-claude-code-context)) |

**Install**

```sh
git clone https://github.com/thabti/herdr-toolkit && cd herdr-toolkit
scripts/install.sh --dry-run
scripts/install.sh
herdr-app do layout.switch --name sab
```

The installer:

- copies `sab/layouts/sab.json` to `~/.config/herdr-app/layouts/`;
- copies the mods `sab-tabs`, `sab-panel`, `sab-open-with`, `sab-settings`, `sab-chrome`, `sab-spaces` and `sab-pane` to `~/.config/herdr-app/mods/`;
- adds four keys to the `layout:sab` section of `keys.json`;
- runs `herdr-app check` on each mod.

It refuses to overwrite a mod or layout of the same name that it didn't install. It marks its own mods with a `.herdr-sab` file.

**Update.** `git pull && scripts/install.sh`. Herdr reloads the mods live.

**Switch back.** Press `ctrl-shift-l`, or pick another layout in Herdr's Settings → Look.

**Remove.** `scripts/install.sh --remove` deletes the layout, the seven mods and the keys it added. Your settings file `~/.config/herdr-app/sab.json` stays; delete it by hand if you like.

`HERDR_APP_HOME=/path scripts/install.sh` installs into another Herdr home.

---

## 2. A tour of the window

`sab` is Herdr's own `main` layout with these changes:

```
┌──────────┬──────────────────────────────────────────────────────────────────┐
│ Spaces   │ [tabs…]  +  │ ☁ ● project ↪ │ ⧉  Files  Changes  PR  Issues  ⚙ │
│          ├───────────────────────────────────────────────┬──────────────────┤
│          │                                               │                  │
│ Agents   │              your panes                       │   side panel     │
│          │                                               │   (on demand)    │
│──────────│                                               │                  │
│ Settings │                                               │                  │
│ herdr-   │                                               │                  │
│ toolkit  │                                               │                  │
│ settings │                                               │                  │
│ Add mach.├───────────────────────────────────────────────┴──────────────────┤
│          │ status bar                                                       │
└──────────┴──────────────────────────────────────────────────────────────────┘
```

Tab bar, left to right:

| Piece | What it does |
|---|---|
| Tabs | Self-naming ([§4](#4-tabs-that-name-themselves)). A Claude tab shows its context %. Click selects, drag reorders, double-click names, right-click opens Herdr's tab menu, and the mouse wheel moves between tabs. |
| `+` | Herdr's new-tab menu: a shell or any installed agent |
| ☁ ● project | gcloud chip: click to switch project ([§6](#6-gcloud-login-and-projects)) |
| ↪ | `gcloud auth login` |
| ⧉ | Open in editor ([§7](#7-open-in-editor)) |
| Files · Changes · PR · Issues | Toggle the side panel ([§3](#3-the-side-panel)). With labels on, Changes shows the focused pane's branch instead of its name ("Changes" when there is none). |
| ⚙ | herdr-toolkit settings ([§9](#9-settings)) |

The sidebar footer gains **herdr-toolkit settings** under Herdr's **Settings**.

### Spaces and worktrees

The spaces list is Herdr's own. Turn on settings → Panels → **Worktrees under their space** (off by default) to add worktrees, the space menu below and repository pins:

- **Every worktree shows under its space.** A space stands for the repository its first terminal is in, or the one you pin. Spaces open on its other worktrees nest under it, as in Herdr. After them come the worktrees no space is open on (`git worktree list`), dimmed. Click one to open a space on it.
- **Start with a terminal or an agent.** Opening a worktree, and **New worktree…**, first ask what the new space starts: **Terminal** or any installed agent (Claude Code, Codex…). Your last choice is preselected, so Enter repeats it; `T` picks Terminal and `1`–`9` an agent.
- **Right-click a space:**
  - **Rename** opens with the space's current name filled in and selected. Type over it, or clear it to go back to the automatic name.
  - **New worktree…** opens Herdr's worktree dialog on that repository. A branch that exists is checked out; a new one starts from the current commit. The checkout goes in `~/.herdr/worktrees/<repo>/<branch>` and opens in a new space.
  - **Open worktree…** lists every checkout of the repository, to switch to or open.
  - **Remove this worktree…** (on a space open on a worktree) closes the space and deletes the checkout, after warning about uncommitted changes and submodules. Tick **Also delete the branch** to run `git branch -d` too (only a merged branch goes).
  - **Set repository…** pins the repository the space stands for. Use it when the space's terminal sits in a folder that isn't a repository, such as `~`. Pick one that's open in a pane, type a path, or **Choose folder…**. **Unpin repository** undoes it. With no repository yet, **New worktree…** asks for one first.
- **Right-click a dimmed worktree** for **Open in a new space…** or **Remove worktree…**.

A pinned space also points the side panel, Finder and Editor at its repository while its pane sits in `~` (or any folder that holds the repository). `cd` into a worktree or another repository and they follow the pane again.

**Context and tickets in the list** (each off by default). With settings → Claude context → **Show context on spaces** on, a space with Claude Code tabs shows its fullest context window, such as `62%`, at the end of its row, red from the warning level and dimmed when every one is idle; the tooltip lists each tab. A space or worktree whose branch (or name) carries a Jira key shows the ticket's title in place of the branch, once [titles](#ticket-titles) are set up.

Pins live in `sab.json` as `spaces.repos` (space id → repository) and go when their space or worktree does. Only spaces on this computer can be pinned. With **Worktrees under their space** off, right-click shows Herdr's own space menu; pins you already set still apply.

---

## 3. The side panel

Click a panel button to show it, and click it again to close it. The panel is 420 px wide; drag its left edge to resize it (300–900 px). **Each space remembers its own panel**: switching spaces brings back the one that space had open, or none.

**Every panel follows the focused pane's folder.** Click into a pane in another repository and the panel switches to it. That is what makes GitHub per session. In a space pinned to a repository ([Spaces and worktrees](#spaces-and-worktrees)), a pane sitting in a folder that holds it, such as `~`, counts as being in the repository. The Finder and Editor buttons follow the same rule.

A hidden panel does no work: it doesn't run git or `gh` and catches up when you show it again.

**Several GitHub accounts.** If you're logged in to `gh` with more than one account (`gh auth status`), for example a personal one and a work one, the PR and Issues panels pick the right one **for each repository**. They try `gh`'s active account first, then each other login, and remember the first one that can see the repository. The footnote names the account used ("Read from GitHub with gh as …"). 

**Switching accounts.** The PR and Issues headers show the account in use (an initial and a login). Click it for the account menu:

- **Automatic**: the first account that can see the repository (it says which).
- **A login**: read this repository with it. That pins the repository (`github.repos` in `sab.json`).
- **Add an account…** runs `gh auth login` in a new tab. `gh` makes the new account active.
- **Account settings…** opens settings → GitHub, which lists every login with **Make active** (`gh auth switch`, so your terminals' `gh` uses it too) and the pinned repositories.

A pinned repository wins over automatic. Owner pins (`github.accounts`, `{"my-org": "login"}`) still work from `sab.json`. The token is read inside a shell (`GH_TOKEN=$(gh auth token -u …)`), so it never appears in a process list. Your active `gh` account doesn't change.

### Files

- A tree of the focused pane's folder. It loads lazily, folder by folder, up to 500 entries per folder and 5,000 in total.
- Git marks beside each file: `A` added or untracked, `M` modified, `D` deleted, `U` conflict.
- Click a file to preview it: Markdown is rendered, and code is shown read-only with syntax colors. Press ← to go back to the tree.
- **Right-click** a file, or use the button at the top right, to open it in an editor or in the **Preview** panel.
- It refreshes on every save in that folder, and every 10 s.

### Changes

- Every uncommitted change in the repository, with `+added −removed` per file and in total.
- The header names the branch (with several sections, the filtered one's, else the pane's own worktree's), or says **Changes** when there is none, such as a detached HEAD.
- The first file's diff shows straight away. Click another file to see its diff; click it again to close.
- **Commit** commits only the files listed, never `git add -A` on the whole tree. You can turn committing off in settings.
- **Create PR** sits beside **Commit** when the branch isn't the base (origin's default branch) and has commits the base doesn't. It pushes the branch (`-u origin HEAD` the first time) and runs `gh pr create --fill`, as a draft by default, with the gh account that can see the repository. Its title and body come from the commits. When the branch already has one, it says so and links it. In a single repository it then switches to the PR panel.
- **A folder of repositories.** When the pane's folder isn't a repository but holds several (`~/work/client/api`, `~/work/client/web`…), the panel finds them (up to 100), up to 2 folders deep (hidden folders, `node_modules`, `vendor`, `dist`, `build` and `target` are skipped), and shows one section per repository with its branch and `+added −removed`. Click a section's header to fold it.
  - The chips under the title filter the list: **All**, or one repository. Repositories without changes are left out of **All**.
  - **Commit** and **Create PR** go to one repository: the one picked in the chips, else the one whose diff is open. The line above the message says which. A repository with no changes but commits ahead of its base (`↑2`) still shows, ready for its pull request.
  - Turn it off, or look deeper, in settings → Panels.
- **Worktrees.** When the pane's repository has linked worktrees (`git worktree add`, or Claude Code's `.claude/worktrees/…`), the panel shows one section per worktree, each with its branch, the same way as a folder of repositories. The pane's own worktree comes first, is marked **here** and always shows. Linked worktrees get a branch icon. A worktree folder inside another (`.claude/worktrees/x`) isn't listed as an untracked change of the outer one.
  - **Commit** and **Create PR** go to the worktree picked in the chips, else the one whose diff is open, else the pane's own.
  - In a folder of repositories, a repository's linked worktrees show right after it, as `api › feature-x`.
  - The worktree list is read again every 30 s, so a new one appears within half a minute. Turn it off in settings → Panels → **Worktrees**.

### Pull requests (PR)

The panel shows **one pull request**: the current branch's own. If the branch has none, it shows the newest open one in the repository and says so.

**N open ›** (top right) turns the panel into a list of every open pull request, grouped as **This branch**, **Yours** and **Others**. Each row shows its state (draft, checks failing, changes requested, checks running, approved, waiting for review, checks passed) and its size. Click a row to show it, and press **Back to #n** to return. Row actions (they can be turned off):

- ↗ opens it in the browser;
- **Review** and **Describe** start those agent tasks for that pull request.

The pull request view, top to bottom:

| Section | Contents |
|---|---|
| Header | `#n · head → base`, title, verdict (ready to merge, conflicts, checks failing, …), author and age; its **labels** (with a picker) and the **Jira ticket** its title or branch names (click to open); files / added / removed / threads / comments / checks counts |
| Actions | **Merge**: press twice within 4 s; uses the repository's allowed method, or the one you set. **Ready for review / Back to draft**, **Close** (or **Reopen**) |
| Description | The body as Markdown, folded when long |
| People | Assignees (plus **Assign to me**) and reviewers with their verdicts. Each has a picker: search, click to add or remove |
| Checks | Failing first; click one to open its page |
| Unresolved threads | First comment, `path:line`, author, replies; click to open it on GitHub |
| Comments | The conversation on the pull request: the latest 5 (**Show earlier** for the rest), author and age; click one to open it on GitHub |
| Ask your agent | **Code review**, **Describe change**, **Explain it**, **Address feedback**, **Resolve conflicts** (only when it conflicts) |
| Files | Changed files; click one to see its diff inline |

Header buttons: refresh, copy the link, open on GitHub. If the branch has no pull request, **Create pull request** pushes it and runs `gh pr create --fill` (a draft by default), then shows the new one.

The panel rereads every 60 s while shown (configurable), and every 20 s while a check is running.

### Issues

Off by default: turn it on in settings → Panels.

- The repository's open issues: the 100 most recently updated by default (configurable).
- Groups: **This branch** (its name carries the issue number), **Assigned to you**, **Opened by you**, **Everyone else**.
- Each row: title, `#n · author · updated · comments · milestone`, assignees and labels.
- **Click a row** to open the issue in your browser.
- **Start** opens a new tab named `#n` running your agent ([§9](#9-settings) → Agent tasks), with the issue as its first message. The default prompt asks the agent to read the issue, plan, and work on a branch named after it, without pushing.
- The filter box matches title, number, label or author.
- ↗ at the top opens the repository's issues page.

### Memory

Off by default: turn it on in settings → Panels. What Claude Code loads as context for the focused pane's folder, with each file's size in approximate tokens (characters ÷ 4):

- **Project instructions**, loaded every session: `CLAUDE.md`, `.claude/CLAUDE.md` and `CLAUDE.local.md` in the folder and every parent, and the repository's `.claude/rules/*.md`.
- **Your instructions**, loaded in every project: `~/.claude/CLAUDE.md` and `~/.claude/rules/*.md`.
- **Auto memory**: `~/.claude/projects/<project>/memory`. `MEMORY.md`, the index, is loaded every session; each memory file below it (with its type and description) only when Claude recalls it. A worktree shares its main checkout's memory, so the panel shows that one.

The header totals what is loaded every session. Click a file to read it; ↗ opens it in an editor. The list follows changes to the memory folder as Claude writes them. This computer only.

### Preview

One file, rendered: Markdown is drawn, anything else shown as read-only code. It reloads whenever the file changes, so you can watch an agent write a plan or a doc. Open it from **Open with → Preview in the panel**, on any text file.

---

### Branch and open PR on each pane

On by default (`pane.branch` and `pane.pr` in settings → Panels → Pane header). Each git pane's header shows its branch name beside the session and ports buttons — click to copy the branch name. When the branch has an open GitHub pull request, `#<number>` appears right beside it (dimmed for drafts); click to open the PR in your browser.

### Ports on each pane

Off by default: turn on **Ports button on panes** in settings → Panels. Each pane's header then has a plug button beside split, zoom and close (shown on hover). While something listens from the pane's folder, the button stays visible with the port numbers: `:3000`, `:3000 :5173`, or `3 ports`.

Click it for a small popup of that pane's ports:

- **This folder**: ports whose process was started in the pane's folder, in a folder inside it, or in a parent of it short of `~` (a server started at the repository root while the pane is in `src/`). Herdr doesn't tell mods which process runs in a pane, so this goes by each process's working folder; a server a script started from elsewhere lands under Other folders.
- **Other folders** (click to expand): every other listening port. Processes started in `/`, such as AirPlay (`ControlCenter`) and other app daemons, only with **System ports** on.

Each row shows the port, a short name for the command (`node vite`, `python http.server`, `java GradleDaemon`) and how long it has run; hover for the full command line and process id. Click a row to open `http://localhost:<port>`, or use the hover buttons to copy the URL or stop the process (`kill`; press again within 4 s to confirm). Esc or a click beside the popup closes it. Commands in `ports.ignore` (`claude`, `antigravity`, `codex`, `language_server` by default: AI agents' own internal bridges) are never listed. A pane on another machine reads that machine's ports in the popup, if it has `lsof`.

For the numbers on the buttons, `sab-tabs` runs `lsof` on this computer every 5 s (about 0.1 s each time) while the setting is on.

### AI Sessions on each pane

Off by default: turn on **Session controls on panes** in settings → Panels. Each AI pane's header (Antigravity, Claude Code, Codex) then gains two controls beside Ports:

- **1-click Copy Session**: shows the short session ID (`622a6005`) and copies a ready-to-paste reference snippet (`Antigravity session <id> (transcript: <path>)`) so another AI or chat can immediately inspect that session.
- **Sessions popup**: opens a popup with **Current pane**, **This folder** (previous sessions from this folder), and expandable **Other folders**. Each row shows its cached LLM summary (or instant local preview until summarized), with buttons to copy the reference snippet, copy the raw session ID, or summarize on demand.

With **Periodic summarization** on (default every 15 min), `sab-tabs` summarizes up to 3 recent sessions whose transcript changed using `sessions.summarizeCommand` (default `claude -p --model haiku --no-session-persistence`) and caches results in `~/.config/herdr-app/data/sab-sessions-summaries.json` by transcript mtime and size. Local panes only.

## 4. Tabs that name themselves

A tab **you haven't named** is named by the first rule that matches:

1. **The issue key** in its pane's branch or folder:
   - Jira-style `WEB-142` anywhere, e.g. `feature/WEB-142-login` or `client-portal-WEB-142`.
   - A GitHub number at the start of a branch name or a path segment: `123-fix-login`, `fix/123-login`, `issue-123`, `gh-123` → `#123`. Off by default (settings → Tab bar).
2. **The agent's own title.** Claude Code titles its terminal with the conversation's name. The status glyph in front (`✳`, braille spinners) is dropped, and generic titles like "Claude Code", shell names or paths are ignored.
3. **The program's name**, e.g. "zsh" or "Claude Code".

Hover a tab to see the full name, such as `WEB-142 · Fix the login redirect`. With [ticket titles](#ticket-titles) on, the key's tab reads `DS-1234 · Fix cart login` and the tooltip carries the title even on a tab you named.

**A name you type always wins.** Double-click the tab or press `F2`. To go back to the automatic name, rename the tab to nothing.

Tabs that herdr-toolkit creates (agent tasks, issue **Start**) get names such as `#214 Review` or `#123`. These count as typed names, so they don't change.

Nothing is written to Herdr: automatic names are only drawn, so other layouts show Herdr's own names.

Settings: turn automatic names off, or choose the sources (Jira keys, GitHub numbers, agent title).

**Open the Jira ticket.** Set your Jira site in settings → Tab bar (for example `https://your-site.atlassian.net`); it's empty by default, and the links only appear once it's set. Then every Jira key herdr-toolkit shows becomes a link to `https://your-site.atlassian.net/browse/DS-1234`:

- **Tabs**: a key in the tab's name, its agent's title, its branch or its folder gives the active tab a ticket button; `⌘⌥J` opens it.
- **Pull requests**: chips for keys in the title or branch, in the header and on each row of the open list; keys in the description become links; chips under comments and review threads that mention one.
- **Issues**: chips for keys in an issue's title.
- **Markdown** in Files and Preview: keys become links.

### Ticket titles

Off by default. With a Jira site set and settings → Tab bar → **Ticket titles** on, herdr-toolkit can fetch each ticket's title for tab names, tab tooltips and the spaces list. It needs a login, kept in a netrc file that curl reads, so the token never appears in a process list:

1. Create an API token at <https://id.atlassian.com/manage-profile/security/api-tokens>.
2. Save it as `~/.config/herdr-app/jira.netrc` (or the path in settings → Tab bar → **Login file**) and make it private:

   ```sh
   printf 'machine your-site.atlassian.net login you@example.com password <API token>\n' > ~/.config/herdr-app/jira.netrc
   chmod 600 ~/.config/herdr-app/jira.netrc
   ```

Titles are fetched with `curl` from `/rest/api/3/issue/KEY`, a few at a time, kept for 30 minutes (`jira.refreshMinutes`) and remembered across restarts. Without the file you get one notice and nothing is fetched; a refused login (401/403) says so once. Turn **Title in the tab's name** off to keep tabs short and have the title in the tooltip only.

One pattern finds them all: two to ten capitals and digits starting with a letter, a dash, a number (`DS-1234`, `WEB2-7`). Lookalikes such as `UTF-8`, `SHA-256` or `ISO-8601` are skipped. For no false matches at all, list your projects in settings → Tab bar → **Projects** (`DS, WEB`): then only those count, and lowercase `ds-1234` in branch and folder names counts too.

---

## 5. Claude Code context

A Claude Code tab shows a small `42%`: how full that conversation's context window is.

- It turns **red** at 80% or more (configurable).
- It is **dimmed** when the agent is idle or the reading is more than 10 minutes old (configurable). The tooltip shows the age, e.g. `Context 42% used, 58% left · of 1000k tokens · Opus 5.5 · last reading 6 min ago`.

**Where the number comes from.** Claude Code reports context only to its **status line**. herdr-toolkit reads a snapshot of what the status line receives: a file named `claude-statusline.json` in one of the snapshot folders (default `~/.harp` and `~/.local/state/herdr/plugins/herdr-agent-usage`).

If you don't have such a status line, add one to `~/.claude/settings.json`. This one saves the snapshot and prints nothing:

```json
{
  "statusLine": {
    "type": "command",
    "command": "mkdir -p \"$HOME/.harp\" && cat > \"$HOME/.harp/claude-statusline.json.$$\" && mv -f \"$HOME/.harp/claude-statusline.json.$$\" \"$HOME/.harp/claude-statusline.json\""
  }
}
```

If you already have a status line, add a `tee` of its input to that file. If you use herdr-agent-usage, its folder is already a default.

**How a reading finds its tab.** The snapshot holds only the conversation that drew last, so herdr-toolkit checks it every 3 s and **keeps the last reading of every conversation** (by `session_id`). A reading belongs to a Claude Code pane when:

1. the pane's title matches the conversation's name; or
2. that pane is the only Claude Code pane in the reading's folder.

Otherwise the tab shows nothing rather than guess. A conversation shows a figure only after its status line has run once while Herdr was open.

**In the spaces list** each space shows the fullest of its tabs' readings ([Spaces and worktrees](#spaces-and-worktrees)). Turn it on in settings → Claude context → **Show context on spaces** (off by default).

---

## 6. gcloud login and projects

The chip shows `☁ ● my-project`:

| Dot | Meaning |
|---|---|
| green | logged in, and the login still works |
| red | not logged in, or the login expired (for example, your organisation requires reauthentication) |
| grey | checking |

The tooltip shows the account, the project, any configured account that differs, and when it last checked.

**Click the chip** (or `⌘⌥P`) to switch project. A popup lists:

- **Configurations**, when you have more than one (`gcloud config configurations list`). Picking one runs `gcloud config configurations activate <name>`.
- **Projects** the account can see (`gcloud projects list`). The ones you used last come first. Picking one runs `gcloud config set project <id>`.

Type to filter, then use ↑/↓ and Enter. If the text matches nothing, Enter sets it as the project id, for a project you can use but not list. The project list is kept for 10 minutes; **Reload** reads it again. Clicking the chip also checks the login again, and the chip updates as soon as you switch.

**↪** (or `⌘⌥G`) opens a tab named "gcloud login" running `gcloud auth login`. Finish in the browser, and the chip turns green within about 10 s: it checks every 10 s for 3 minutes after a login starts. Close the tab when you're done.

What it runs: `gcloud config list` and `gcloud auth list` every 2 minutes. If **Check the login still works** is on, it also runs `gcloud auth print-access-token` every 10 minutes. That command uses the network, and it is the only check that catches an expired session. If `gcloud` isn't installed, the chip doesn't show.

Settings: the chip can show the project, the account, or just the dot. You can also change the intervals, turn off the token check, and change the login command (for example `auth login --update-adc` to refresh application-default credentials too).

The chip reflects your **active gcloud configuration**, which is global, not per terminal: switching project changes it for every terminal, and for agents already running.

---

## 7. Open in editor

The Finder button (left of **Editor**) opens the focused pane's folder in Finder. It's greyed out for a pane on another machine.

`⌘⇧O`, the **Editor** button in the tab bar, or **Open with…** in Files and Preview opens a small list of the editors installed on this Mac:

- Cursor, VS Code (and Insiders), Windsurf, Antigravity, Kiro, Trae, VSCodium, Positron, Zed, Sublime Text, IntelliJ IDEA, WebStorm, PyCharm, GoLand, PhpStorm, RubyMine, RustRover, CLion, Rider, Fleet, Nova, BBEdit, TextMate, Xcode;
- in a split: Neovim, Helix, Vim.

The one you used last comes first. Press **Enter** or click to open, **1–9** to pick directly, or **Esc** to leave. For a text file, **Preview in the panel** is offered first.

For a space on another machine, the VS Code family and Zed open over SSH; the others show "local only".

---

## 8. Workflows

**Review a teammate's pull request**

1. Click into a pane in the repository and open **PR**.
2. Click **N open ›** and pick theirs, or click **Review** on its row.
3. A tab named `#214 Review` starts your agent with the review task. Read its findings there.
4. Back in the panel: check the checks and threads, then **Merge** (press it twice).

**Write your own pull request's description**

On your branch, open **PR** and click **Describe change**. The agent drafts the description and shows it to you. Once you approve, it updates GitHub with `gh pr edit`.

**Pick up an issue**

Open **Issues**, find the issue (type in the filter), and click **Start**. A tab named `#123` starts your agent on it. The agent creates a branch like `123-short-slug`, so tabs and Issues then recognise it as **This branch**.

**Fix review feedback**

On the branch, open **PR** and click **Address feedback**. The agent fetches the unresolved threads and failing checks and works through them.

**Your gcloud session expired mid-task**

The chip turns red. Click ↪, sign in, and the chip turns green.

**Watch an agent write a doc**

Right-click the file in **Files** → **Preview in the panel**. It refreshes as the agent writes.

---

## 9. Settings

Open **herdr-toolkit settings** from:

- the sidebar footer, under Herdr's **Settings**;
- the tab bar's ⚙;
- `⌘⌥,`.

It looks like Herdr's own Settings and saves as you click. There is no Save button.

> **Why not inside Herdr's Settings?** Herdr's Settings window has a fixed list of sections and is rewritten on every start, so a mod can't add a section to it. herdr-toolkit settings is its sibling and links back (**Herdr settings…**).

### Every setting

| Page | Setting | Default | Notes |
|---|---|---|---|
| **Tab bar** | Name tabs automatically | on | Off: Herdr's own names |
| | Use: Jira keys · GitHub #123 · Agent title | Jira and agent title on | chips |
| | Jira site | none | e.g. `https://your-site.atlassian.net`; every DS-1234 shown links to `<site>/browse/DS-1234` |
| | Projects | any | `DS, WEB`: only these keys count; lowercase in branches too |
| | Ticket titles | off | needs the site and the login file |
| | Login file | `~/.config/herdr-app/jira.netrc` | `machine <site> login <email> password <token>` |
| | Title in the tab's name | on | off: title in the tooltip only |
| | Open in Finder | on | the focused pane's folder |
| | Open in editor | on | `⌘⇧O` works either way |
| | Labels beside icons | on | Off: icons only |
| **Panels** | Files · Changes · Pull requests · Issues · Memory | Issues and Memory off | chips; off: no button |
| | Commit from Changes | on | |
| | Create PR from Changes | on | push + `gh pr create --fill` |
| | Create pull requests as drafts | on | Changes and PR panels |
| | Worktrees | on | a repository with linked worktrees shows one section per worktree |
| | Repositories in subfolders | on | a folder that isn't a repository shows each one inside it |
| | Look for them | 2 deep | 1 to 5 folders below the pane's folder |
| | Worktrees under their space | off | also worktrees no space is open on; pins (`spaces.repos`) come from a space's right-click |
| | Pull request sections | all on | Description · People · Checks · Threads · Comments · Agent · Files |
| | Merge with | Repo default | Squash · Merge · Rebase |
| | Actions on the open list | on | ↗, Review, Describe |
| | Issues: show up to | 100 | 25–500 |
| | Branch name on panes | on | git branch in each pane's header; click to copy |
| | Open PR number on panes | on | `#123` beside the branch when an open PR exists; click to open in browser |
| | Ports button on panes | off | a plug in each pane's header; the ports listening from its folder |
| | Ports: check every | 5 s | 2–60 s, lsof in the background |
| | System ports | off | Other folders also lists processes started in `/` |
| | Session controls on panes | off | beside Ports: 1-click Copy Session reference + Sessions & summaries popup |
| | Periodic summarization | on | summarize recent sessions in the background, cached by mtime/size |
| | Summarize every | 15 m | 5–120 m |
| | Summarizer command | `claude -p --model haiku --no-session-persistence` | CLI run with the prompt as its last argument |
| **GitHub** | Logged in to gh | — | every login; **Make active** (`gh auth switch`), **Add…** (`gh auth login`) |
| | Find it automatically | on | first account that can see the repository |
| | Pinned | none | `owner/name=login, …`; the panels' account menu sets these |
| **Agent tasks** | Start tasks with | Claude Code | any installed agent, or the first installed |
| | Tasks | all on | Code review · Describe change · Explain · Address feedback · Resolve conflicts · Start on issue |
| | Prompts | built-in | file only, see below |
| **Claude context** | Show context on tabs | on | |
| | Show context on spaces | off | the fullest per space in the sidebar |
| | Warn from | 80% | 50–100 |
| | Snapshot folders | `~/.harp`, herdr-agent-usage's | comma separated |
| **gcloud** | Show gcloud login | on | |
| | Chip shows | Project | Project · Account · Dot only |
| | Catch an expired login | on | network: `print-access-token` |
| | Login command | `auth login` | args after `gcloud` |

Only in `sab.json` (fine as they are for most people): `pr.refreshSeconds` (60), `issues.refreshSeconds` (120), `gcloud.refreshMinutes` (2), `gcloud.tokenCheckMinutes` (10), `context.staleMinutes` (10), `jira.refreshMinutes` (30), `github.accounts` (owner pins), `ports.ignore` (`["claude"]`, commands never listed).

### Export

**Export settings…** (bottom left of the settings window) asks for a folder and writes `herdr-toolkit-settings.json` there, then shows it in Finder. A file with that name already there is kept, and the new one gets the date and time in its name. It holds what you changed from the defaults, as `sab.json` does. To use it on another Mac, copy it over `~/.config/herdr-app/sab.json`. Repository pins (`spaces.repos`) refer to this computer's spaces, so they won't match there.

### The settings file

The file is `~/.config/herdr-app/sab.json`. It holds **only what you changed**, so new defaults in later versions still reach you. You can edit it by hand: herdr-toolkit rereads it every ~3 s. If it isn't valid JSON, the last good settings stay and a notification says why.

```json
{
  "tabs": { "agentTitle": false },
  "panels": { "issues": false },
  "context": { "warnAt": 70, "cacheRoots": ["~/.harp"] },
  "gcloud": { "label": "account", "loginArgs": ["auth", "login", "--update-adc"] },
  "agent": { "prefer": "codex" },
  "pr": { "mergeMethod": "squash", "sections": { "files": false } },
  "issues": { "limit": 50 }
}
```

All keys and defaults are in [`sab/shared/config.js`](../sab/shared/config.js).

### Custom prompts

Replace any agent task's first message with `prompts.<task>`. The tasks are `review`, `describe`, `explain`, `feedback`, `conflicts` and `issue`. Placeholders: `{number}`, `{url}`, `{title}`, `{head}` (branch), `{base}`.

```json
{
  "prompts": {
    "review": "Review {url} ({title}) against CONTRIBUTING.md. Security and data-loss risks first. Findings only, file:line each.",
    "issue": "Read {url} with gh. Propose a plan and wait for my go before changing code."
  }
}
```

---

## 10. Troubleshooting

**Check first.** `herdr-app status` lists errors from layouts and mods; `errors: []` means none. `herdr-app check ~/.config/herdr-app/mods/sab-tabs` (or any sab mod) loads a mod once and prints what is wrong.

| Symptom | Cause and fix |
|---|---|
| PR or Issues: "The GitHub CLI is not installed." | Install `gh` and run `gh auth login`. |
| PR or Issues: "… can't see owner/repo" | None of your `gh` logins can read that repository. Run `gh auth login` with an account that can, then **Try again**. If one can but wasn't picked, choose it from the panel's gh menu, or pin it in settings → GitHub. |
| PR or Issues: "GitHub could not be read." | The first line of `gh`'s error is shown. Usually auth (`gh auth status`) or a repository whose `origin` isn't on GitHub. |
| "No repository here" | The focused pane isn't inside a git repository. Click into one. |
| "Issues are turned off for this repository." | Issues are disabled on GitHub for that repository. |
| No context % on a Claude tab | No snapshot yet (see [§5](#5-claude-code-context)), or no reading matched (several Claude panes in one folder, and a title that isn't the session name). Check that `claude-statusline.json` updates when that agent works. |
| gcloud chip red right after logging in | Wait ~10 s, or click the chip (it checks again). Running `gcloud auth print-access-token` in a terminal shows the real error. |
| gcloud chip missing | `gcloud` isn't on Herdr's PATH, or it is turned off in settings. |
| Panel buttons gone | Turned off in settings → Side panels. |
| Settings don't stick | Check that `~/.config/herdr-app/sab.json` is valid JSON; a notification says so if it isn't. |
| Something is badly wrong | `ctrl-shift-l` switches layouts. `ctrl-alt-shift-escape` is Herdr's escape hatch: it always goes back to `main`. |

---

## 11. How it is built

The project was called herdr-sab, and its internal names keep the `sab` prefix: the `sab` layout, the `sab-*` mods, `~/.config/herdr-app/sab.json`, the `layout:sab` keys and the installer's `.herdr-sab` marker. Renaming them would break existing installs, so only the visible name changed.

```
sab/
  layouts/sab.json        Herdr's main layout; tabs → sab-tabs, footer → sab-chrome,
                          panel-body stack holds the six panels; pane headers → sab-pane
  keys.json               layout:sab keys, merged by the installer
  shared/config.js        settings defaults + load/save; copied into each mod
  shared/jira.js          Jira ticket titles (curl + netrc), shared "sab.jira.titles"
  shared/portscan.js      listening ports (lsof + ps) and which belong to a folder
  shared/sessiondata.js   AI session discovery (Antigravity, Claude Code, Codex) & periodic summarizer
  mods/
    sab-tabs/             tab bar: names, context, gcloud (gcloud.js: project switcher), buttons; publishes sab.json
      context.js          status-line snapshot readings
    sab-panel/            one mod, six panels chosen by props.panel, plus the ports and sessions popups
      files.js changes.js pr.js issues.js memory.js preview.js ports.js sessions.js lib.js icons/
    sab-open-with/        the editor picker
    sab-settings/         the settings window
    sab-chrome/           Herdr's sidebar footer + "herdr-toolkit settings"
    sab-pane/             Herdr's pane header + the ports and AI session buttons
    sab-spaces/           Herdr's spaces list + worktrees, pinned repos, context %, ticket titles
      list.js menus.js git.js   the list; its menus and dialogs (props.view); git helpers
scripts/
  install.sh              install / --dry-run / --remove
  sync-shared.sh          copies sab/shared/*.js into the mods
docs/GUIDE.md             this guide
```

**Design notes**

- **Panels are stack children, not mounted on demand.** `sab-tabs` uses `layout.select` / `layout.show` / `layout.hide`, as Herdr's own tab bar does, and never rewrites the layout tree. A hidden panel stays alive, so each panel checks `isShown(id)` before reading git or GitHub.
- **Settings flow.** `sab-tabs` (always on screen) reads `sab.json` every 3 s and publishes it as shared `sab.settings`. Every mod reads `cfg()` (defaults with the file laid over them) and re-renders when it changes. `sab-settings` writes the file, as a diff from the defaults, and publishes at once.
- **Shared code.** Herdr mods can't import each other's files, so `sab/shared/*.js` (config, jira, gh, portscan) is copied into each mod by `scripts/sync-shared.sh`. Edit only the shared copy, then run the script (`install.sh` runs it too).
- **No spinners.** Working states use slow `.loop("opacity")` dots. A `.spin()` redraws the whole window constantly.

**Developing**

```sh
scripts/sync-shared.sh
for m in sab/mods/*; do herdr-app check "$PWD/$m"; done
scripts/install.sh                      # Herdr hot-reloads the mods
herdr-app status                        # errors: []
herdr-app shot /tmp/sab.png             # last rendered frame (bring Herdr to front first)
```

Read `~/.config/herdr-app/AGENTS.md` and the `.d.ts` files next to it for Herdr's mod API; they match your installed version.
