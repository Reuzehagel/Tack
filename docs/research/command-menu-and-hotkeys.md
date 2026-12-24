# Command menus and hotkeys

What Linear and other keyboard-first products do, and what the web platform and accessibility rules allow.
Every source was read on 24 December 2026.
A date beside a link is the date the page itself shows, or the date of the archived copy.
"Inference" marks a conclusion drawn here from the sources, not something a source says.
Tack's own code was not read for this.

## The practices most worth adopting

1. **One target rule for every surface.**
   In Linear, highlighting an issue (by hovering it, or with the arrows or `J`/`K`) or selecting several makes shortcuts, the command menu and the right-click menu all act on it ([Linear: Issues](https://linear.app/docs/creating-issues)).
2. **Put the actions for the current target first, then everything else.**
   Linear orders groups by what you are focused on or the view you are in ([Linear changelog, December 2019](https://linear.app/changelog/2019-12-18-new-command-menu)), and Superhuman hides only commands that are fully irrelevant and raises the score of the fitting ones ([Superhuman, October 2021](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/)).
3. **Search the second step from the first.**
   In Linear, typing a label's name finds the command that adds that label, without first opening the add-label step ([Linear changelog, August 2020](https://linear.app/changelog/2020-08-13-linear-preview-view-options)); cmdk documents the same pattern ([cmdk README](https://github.com/dip/cmdk#show-sub-items-when-searching)).
4. **Make a property key open the same picker as the menu's second step.**
   Linear opens the command menu's own picker, near the control, when you set a property ([Linear changelog, October 2019](https://linear.app/changelog/2019-10-07-contextual-command-menu)).
5. **Match loosely and give each command aliases.**
   Superhuman scores the query against the title and every alias and keeps the best score ([Superhuman](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/)), cmdk takes `keywords` per item ([cmdk README](https://github.com/dip/cmdk)), and Linear moved its menu to fuzzy search in September 2026 ([Linear changelog](https://linear.app/changelog/2026-09-03-priority-inbox)).
6. **Let use affect the order.**
   VS Code ([source](https://github.com/microsoft/vscode/blob/main/src/vs/platform/quickinput/browser/commandsQuickAccess.ts)), Raycast ([Search Bar](https://manual.raycast.com/search-bar)) and Slack ([Slack Engineering, January 2016](https://slack.engineering/a-faster-smarter-quick-switcher/)) all do, though they weigh it differently.
7. **Show each command's key wherever the command appears.**
   Raycast shows it at the right of each action ([Action Panel](https://manual.raycast.com/action-panel)), Linear shows it in its right-click menus ([Linear changelog, April 2020](https://linear.app/changelog/2020-04-13-branch-naming)), and the ARIA spec says authors should expose shortcuts so everyone can find them, for example in a tooltip ([WAI-ARIA 1.2](https://www.w3.org/TR/wai-aria-1.2/#aria-keyshortcuts)).
8. **Open a searchable list of shortcuts with `?`, and with `Cmd/Ctrl /`.**
   Linear has both ([March 2021](https://linear.app/changelog/2021-03-25-keyboard-shortcuts-help), [January 2025](https://linear.app/changelog/2025-01-23-pull-request-reviews)), GitHub uses `?` ([GitHub Docs](https://docs.github.com/en/get-started/accessibility/keyboard-shortcuts)) and Slack uses `Cmd/Ctrl /` ([Slack Help](https://slack.com/help/articles/201374536-Slack-keyboard-shortcuts)).
9. **Give people a switch that turns off the character keys.**
   WCAG 2.2 SC 2.1.4 (Level A) needs a way to turn off or remap them, and it counts sequences such as `G` then `A` ([W3C: Understanding 2.1.4](https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html)); GitHub's setting turns them off and leaves the modifier shortcuts on ([GitHub Docs](https://docs.github.com/en/account-and-profile/how-tos/account-settings/managing-accessibility-settings)).
10. **Build the menu as a combobox with a listbox, inside a modal dialog.**
    Focus stays in the input, `aria-activedescendant` names the highlighted option, and closing returns focus to where it was ([APG combobox](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/), [APG dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)).
11. **Never bind the keys the browser keeps, and check each modifier shortcut on Windows and Mac separately.**
    Chrome and Firefox withhold new tab, new window and close from pages (sources under [Keys to leave alone](#keys-to-leave-alone)), and Linear uses different keys on Windows where the Mac one clashes ([November 2021](https://linear.app/changelog/2021-11-08-linear-preview-new-filters), [January 2025](https://linear.app/changelog/2025-01-23-pull-request-reviews)).
12. **Make the open key a toggle, and let a second press get past an editor's link shortcut.**
    Superhuman and GitHub both close the menu with the key that opened it ([Superhuman](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/), [GitHub Docs](https://docs.github.com/en/get-started/accessibility/github-command-palette)); in Superhuman's editor the first `Cmd K` makes a link and the second opens the menu ([Superhuman](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/)).

## Linear's keys

No complete public list was found: [the docs URL you would expect](https://linear.app/docs/keyboard-shortcuts) returns a 404, and the list lives behind `?` in the app ([March 2021](https://linear.app/changelog/2021-03-25-keyboard-shortcuts-help)).
The keys below come from Linear's docs, its changelog, and archived copies of its docs.
**Current** means a live docs page.
**Changelog** means announced on that date, and possibly changed since.
**Archived** means an older copy of Linear's docs, so check it in the app before copying it.
`Alt` is `Option` on a Mac.

### Issues

| Action                              | Key                                             | Source                                                                                                                                        |
| ----------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| New issue                           | `C`                                             | Current: [Issues](https://linear.app/docs/creating-issues)                                                                                    |
| New issue, full screen              | `V`                                             | Changelog: [March 2021](https://linear.app/changelog/2021-03-10-new-issue-creation-ui)                                                        |
| New issue from a template           | `Alt C`                                         | Current: [Issue templates](https://linear.app/docs/issue-templates)                                                                           |
| Status                              | `S`                                             | Archived: [Issue status, December 2023](https://web.archive.org/web/20231225132537/https://linear.app/docs/configuring-workflows)             |
| Set the nth status                  | `Cmd/Ctrl Alt 1` to `9`                         | Changelog: [May 2020](https://linear.app/changelog/2020-05-26-setting-an-issue-s-status)                                                      |
| Priority                            | `P`                                             | Current: [Issue properties](https://linear.app/docs/issue-property#priority)                                                                  |
| Assignee                            | `A`                                             | Current: [Assign issues](https://linear.app/docs/assigning-issues)                                                                            |
| Assign to me                        | `I`                                             | Current: [Assign issues](https://linear.app/docs/assigning-issues)                                                                            |
| Labels                              | `L`                                             | Current: [Issue properties](https://linear.app/docs/issue-property#issue-labels)                                                              |
| Due date                            | `Shift D`                                       | Current: [Issue properties](https://linear.app/docs/issue-property#due-dates)                                                                 |
| Remove due date                     | `Cmd/Ctrl Shift D`                              | Archived: [Due dates, December 2023](https://web.archive.org/web/20231225132558/https://linear.app/docs/due-dates)                            |
| Estimate                            | `Shift E`                                       | Current: [Issue properties](https://linear.app/docs/issue-property#estimates)                                                                 |
| Project                             | `Shift P`                                       | Current: [Projects](https://linear.app/docs/projects)                                                                                         |
| Milestone                           | `Shift M`                                       | Current: [Project milestones](https://linear.app/docs/project-milestones)                                                                     |
| Move to another team                | `Cmd/Ctrl Shift M`                              | Current: [Issues](https://linear.app/docs/creating-issues)                                                                                    |
| Set parent                          | `Cmd Shift P` (only the Mac key is printed)     | Current: [Parent and sub-issues](https://linear.app/docs/parent-and-sub-issues)                                                               |
| New sub-issue                       | `Cmd/Ctrl Shift O`                              | Current: [Parent and sub-issues](https://linear.app/docs/parent-and-sub-issues)                                                               |
| Open the parent, open the sub-issue | `Cmd/Ctrl Shift ↑`, `Cmd/Ctrl Shift ↓`          | Changelog: [March 2020](https://linear.app/changelog/2020-03-11-issue-relations)                                                              |
| Blocked by                          | `M` then `B`                                    | Current: [Issue properties](https://linear.app/docs/issue-property#issue-relations)                                                           |
| Blocking                            | `M` then `X`                                    | Current: [Issue properties](https://linear.app/docs/issue-property#issue-relations)                                                           |
| Related to                          | `M` then `R`                                    | Current: [Issue properties](https://linear.app/docs/issue-property#issue-relations)                                                           |
| Duplicate of                        | `M` then `D`                                    | Changelog: [August 2020](https://linear.app/changelog/2020-08-19-auto-close-and-auto-archive)                                                 |
| Copy ID                             | `Cmd/Ctrl .`                                    | Changelog: [June 2019](https://linear.app/changelog/2019-06-20-international-keyboard-shortcut-improvements)                                  |
| Copy link                           | `Cmd/Ctrl Shift ,`                              | Changelog: [February 2020](https://linear.app/changelog/2020-02-03-automated-google-sheets-export)                                            |
| Copy branch name                    | `Cmd/Ctrl Shift .`                              | Current: [GitLab](https://linear.app/docs/gitlab)                                                                                             |
| Copy title                          | `Cmd Shift '`                                   | Changelog: [April 2022](https://linear.app/changelog/2022-04-07-hackweek)                                                                     |
| Copy as Markdown                    | `Cmd Alt C`                                     | Current: [Exporting data](https://linear.app/docs/exporting-data)                                                                             |
| Rename                              | `Shift R`                                       | Changelog: [December 2023](https://linear.app/changelog/2023-12-06-editor-improvements)                                                       |
| Edit the description                | `Alt E`, was `E`                                | Changelog: [March 2023](https://linear.app/changelog/2023-03-16-slas); the current [Figma](https://linear.app/docs/figma) page still says `E` |
| Reply to a comment                  | `R`                                             | Changelog: [December 2023](https://linear.app/changelog/2023-12-06-editor-improvements)                                                       |
| New comment                         | `Ctrl M`                                        | Changelog: [February 2020](https://linear.app/changelog/2020-02-20)                                                                           |
| Send a comment                      | `Cmd/Ctrl Enter`, or `Enter` by preference      | Current: [Preferences](https://linear.app/docs/account-preferences)                                                                           |
| Subscribe or unsubscribe            | `Shift S`                                       | Current: [My issues](https://linear.app/docs/my-issues)                                                                                       |
| Favorite                            | `Alt F`                                         | Current: [Favorites](https://linear.app/docs/favorites)                                                                                       |
| Remind me                           | `H` in the docs, `Shift H` in a newer changelog | Current: [Inbox](https://linear.app/docs/inbox); changelog: [June 2025](https://linear.app/changelog/2025-06-12-project-labels)               |
| Delete                              | `Cmd/Ctrl Delete`                               | Current: [Delete and archive](https://linear.app/docs/delete-archive-issues)                                                                  |
| Undo                                | `Cmd/Ctrl Z`                                    | Current: [Delete and archive](https://linear.app/docs/delete-archive-issues)                                                                  |

### Lists and boards

| Action                         | Key                                            | Source                                                                                                                                                                                                                                                |
| ------------------------------ | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Move the highlight             | `↑`/`↓` or `K`/`J`                             | Current: [Issues](https://linear.app/docs/creating-issues)                                                                                                                                                                                            |
| Move between board columns     | `←`/`→`                                        | Changelog: [April 2024](https://linear.app/changelog/2024-04-03-swimlanes)                                                                                                                                                                            |
| First, last                    | `Cmd/Ctrl ↑`, `Cmd/Ctrl ↓`                     | Changelog: [May 2020](https://linear.app/changelog/2020-05-05)                                                                                                                                                                                        |
| Open the highlighted issue     | `Enter`                                        | Archived: [Select issues, January 2022](https://web.archive.org/web/20220129051028/https://linear.app/docs/select-issues); it also lists `O`, which a [changelog that month](https://linear.app/changelog/2022-01-12-link-with-jira) says was removed |
| Open the selection in new tabs | `Cmd/Ctrl Enter`                               | Changelog: [April 2024](https://linear.app/changelog/2024-04-24-editor-improvements)                                                                                                                                                                  |
| Peek                           | `Space`, or hold it                            | Current for `Space`: [Board layout](https://linear.app/docs/board-layout); holding is archived: [Peek, January 2022](https://web.archive.org/web/20220129045015/https://linear.app/docs/peek)                                                         |
| Select                         | `X`                                            | Current: [Issues](https://linear.app/docs/creating-issues)                                                                                                                                                                                            |
| Extend the selection           | `Shift ↑`, `Shift ↓`                           | Current: [Issues](https://linear.app/docs/creating-issues)                                                                                                                                                                                            |
| Select all                     | `Cmd/Ctrl A`                                   | Current: [Issues](https://linear.app/docs/creating-issues)                                                                                                                                                                                            |
| Clear the selection            | `Esc`                                          | Current: [Issues](https://linear.app/docs/creating-issues)                                                                                                                                                                                            |
| Move up, down                  | `Alt ↑`, `Alt ↓`                               | Current: [Issues](https://linear.app/docs/creating-issues)                                                                                                                                                                                            |
| Move to top, bottom            | `Alt Shift ↑`, `Alt Shift ↓`                   | Current: [Issues](https://linear.app/docs/creating-issues)                                                                                                                                                                                            |
| Move a card between columns    | Mac `Alt ←`/`Alt →`, Windows `Ctrl ←`/`Ctrl →` | Changelog: [March 2022](https://linear.app/changelog/2022-03-15-new-desktop-app), [September 2022](https://linear.app/changelog/2022-09-22-cycles-and-graph-improvements)                                                                             |
| Collapse a group               | `T`                                            | Current: [Board layout](https://linear.app/docs/board-layout)                                                                                                                                                                                         |
| Filter                         | `F`                                            | Current: [Filters](https://linear.app/docs/filters)                                                                                                                                                                                                   |
| Display options                | `Shift V`                                      | Current: [Display options](https://linear.app/docs/display-options)                                                                                                                                                                                   |
| List or board                  | `Cmd/Ctrl B`                                   | Current: [Display options](https://linear.app/docs/display-options)                                                                                                                                                                                   |
| Save as a view                 | `Alt V`                                        | Current: [Custom views](https://linear.app/docs/custom-views)                                                                                                                                                                                         |
| Find in this view              | `Cmd/Ctrl F`                                   | Current: [Search](https://linear.app/docs/search)                                                                                                                                                                                                     |
| Switch a page's tabs           | `1`, `2`, `3` and so on                        | Changelog: [August 2023](https://linear.app/changelog/2023-08-16-project-progress-reports)                                                                                                                                                            |

### Navigation and the app

| Action                                | Key                    | Source                                                                                                                                                                 |
| ------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Command menu                          | `Cmd/Ctrl K`           | Current: [Issues](https://linear.app/docs/creating-issues)                                                                                                             |
| Search                                | `/`                    | Current: [Search](https://linear.app/docs/search)                                                                                                                      |
| Shortcuts list                        | `?`, `Cmd/Ctrl /`      | Changelog: [March 2021](https://linear.app/changelog/2021-03-25-keyboard-shortcuts-help), [January 2025](https://linear.app/changelog/2025-01-23-pull-request-reviews) |
| Go to Inbox                           | `G` then `I`           | Current: [Inbox](https://linear.app/docs/inbox)                                                                                                                        |
| Go to My issues                       | `G` then `M`           | Current: [My issues](https://linear.app/docs/my-issues)                                                                                                                |
| Go to active issues, backlog, archive | `G` then `A`, `B`, `X` | Current: [Team pages](https://linear.app/docs/default-team-pages)                                                                                                      |
| Go to views                           | `G` then `U`           | Changelog: [January 2026](https://linear.app/changelog/2026-01-22-customize-your-navigation-in-linear-mobile)                                                          |
| Go to reviews                         | `G` then `R`           | Current: [Reviews](https://linear.app/docs/reviews)                                                                                                                    |
| Go to customers                       | `G` then `Q`           | Current: [Customer requests](https://linear.app/docs/customer-requests)                                                                                                |
| Go to settings                        | `G` then `S`           | Current: [Sentry](https://linear.app/docs/sentry)                                                                                                                      |
| Open an issue by name or ID           | `O` then `I`           | Current: [Search](https://linear.app/docs/search)                                                                                                                      |
| Open a project                        | `O` then `P`           | Current: [Project notifications](https://linear.app/docs/project-notifications)                                                                                        |
| Open a label, open a user             | `O` then `L`, `U`      | Current: [Custom views](https://linear.app/docs/custom-views)                                                                                                          |
| Open a team                           | `O` then `T`           | Current: [Teams](https://linear.app/docs/teams)                                                                                                                        |
| Open a favorite                       | `O` then `F`           | Current: [Favorites](https://linear.app/docs/favorites)                                                                                                                |
| Open a view                           | `O` then `V`           | Changelog: [April 2026](https://linear.app/changelog/2026-04-02-web-forms-for-linear-asks)                                                                             |
| Open a document                       | `O` then `D`           | Changelog: [February 2022](https://linear.app/changelog/2022-02-03-github-commit-linking)                                                                              |
| Open a settings page                  | `O` then `S`           | Changelog: [July 2025](https://linear.app/changelog/2025-07-24-dashboards)                                                                                             |
| Switch workspace                      | `O` then `W`           | Current: [Workspaces](https://linear.app/docs/workspaces)                                                                                                              |
| Collapse the sidebar                  | `[`                    | Changelog: [January 2023](https://linear.app/changelog/unpublished-collapsible-sidebar)                                                                                |
| Details pane                          | `Cmd/Ctrl I`           | Current: [Projects](https://linear.app/docs/projects)                                                                                                                  |

The pattern in these tables is that `G` goes straight to a fixed page, `O` opens a picker to choose one thing, and `M` marks a relation (inference).
A bare letter sets a common property (`S`, `P`, `A`, `L`), and `Shift` plus a letter sets a less common one (`Shift D`, `Shift E`, `Shift P`, `Shift M`) (inference).

## How Linear's command menu behaves

### What it acts on

- Highlighting or selecting an issue lets you act on it with shortcuts, the command menu or the right-click menu, and nothing is selected when a list opens ([Issues](https://linear.app/docs/creating-issues)).
- The highlight follows both the cursor and the arrows or `J`/`K`, so hovered and focused are one state ([Issues](https://linear.app/docs/creating-issues)).
- One issue needs no selecting, because any shortcut changes the issue that is highlighted ([archived docs, January 2022](https://web.archive.org/web/20220129051028/https://linear.app/docs/select-issues)).
- With issues selected, `Cmd/Ctrl K` offers actions for the selection ([Issues](https://linear.app/docs/creating-issues)).
- A missing action usually means it can't apply to everything selected ([archived docs, January 2022](https://web.archive.org/web/20220129051028/https://linear.app/docs/select-issues)).
- On an open issue, the menu offers that issue's actions ([Editor](https://linear.app/docs/editor)).
- When the selected issues differ, the menu marks a value only some of them have with a dash ([April 2024](https://linear.app/changelog/2024-04-24-editor-improvements)).

### Steps inside the menu

- Choosing a command that needs a value opens its values as a second list, with the first one highlighted ([January 2023](https://linear.app/changelog/unpublished-collapsible-sidebar)).
- Searching at the top level also finds the second-level values, shown as the command plus the value ([August 2020](https://linear.app/changelog/2020-08-13-linear-preview-view-options)).
- A picker opened from a control appears beside it ([October 2019](https://linear.app/changelog/2019-10-07-contextual-command-menu)).
- A small menu opens its next step in place, not in the large command menu ([November 2021](https://linear.app/changelog/2021-11-18-front-integration-and-universal-links)).
- In a list with checkboxes, `Space` toggles a value, and `Enter` on a ticked value you haven't just toggled unticks it instead of closing the menu ([November 2021](https://linear.app/changelog/2021-11-18-front-integration-and-universal-links)).
- In a list with numbers, typing the number filters to that option ([March 2021](https://linear.app/changelog/2021-03-18-apple-m1-and-windows-desktop)).

### Keys shown beside commands

- Right-click menus show them ([April 2020](https://linear.app/changelog/2020-04-13-branch-naming)), and Linear wrote that people learn shortcuts there ([Linear, September 2020](https://linear.app/now/invisible-details)).
- The same post names searching the command menu as a way to look up a forgotten shortcut ([Linear, September 2020](https://linear.app/now/invisible-details)), so the menu shows them too (inference).
- A picker shows its own shortcut in its input ([May 2026](https://linear.app/changelog/2026-05-27-linear-diffs)).
- An optional trainer hints at the shortcut after you click certain buttons and menus ([May 2023](https://linear.app/changelog/2023-05-11-issue-drafts)).

### Order, recents and matching

- Commands are grouped by function, and the group for your current view or focus comes first ([December 2019](https://linear.app/changelog/2019-12-18-new-command-menu)).
- Matching became fuzzy in [September 2026](https://linear.app/changelog/2026-09-03-priority-inbox) and has ignored accents since [January 2024](https://linear.app/changelog/2024-01-17-project-timeframes).
- Typing `i`, `p`, `u`, `t`, `l`, `f` or `d` and a space limits the menu to issues, projects, users, teams, labels, favorites or documents ([Search](https://linear.app/docs/search)).
- Pasting an issue ID or a Git branch name opens that issue ([April 2021](https://linear.app/changelog/2021-04-23-smaller-improvements-and-april-22-outage)).
- Recent issues and searches are documented for `/` and for `O` then `I`, not for the command menu ([Search](https://linear.app/docs/search)).
- Linear took free issue search out of the menu in 2021 because it was clumsy there ([April 2021](https://linear.app/changelog/2021-04-23-smaller-improvements-and-april-22-outage)), and today's docs offer issues again behind the `i` prefix ([Search](https://linear.app/docs/search)).

### Lessons from its changelog

- Pressing `Cmd/Ctrl K` twice quickly once left the menu closed instead of reopening it ([March 2025](https://linear.app/changelog/2025-03-06-sub-teams)).
- Typing with a Chinese, Japanese or Korean input method once froze the menu ([February 2026](https://linear.app/changelog/2026-02-05-linear-mcp-for-product-management)).
- `Alt` plus a letter was once treated as the plain letter on Windows and Linux ([May 2026](https://linear.app/changelog/2026-05-14-code-intelligence)).
- Global shortcuts once fired while someone edited a date field ([August 2024](https://linear.app/changelog/2024-08-08-project-dependencies)).
- `O` stopped opening an issue because it clashed with the sequences that start with `O` ([January 2022](https://linear.app/changelog/2022-01-12-link-with-jira)).
- Assigning an issue to yourself by shortcut now shows a toast ([April 2024](https://linear.app/changelog/2024-04-24-editor-improvements)).

## What other products say

### Superhuman

Everything here comes from [How to build a remarkable command palette](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/) by Tim Boucher (12 October 2021).

- One key opens it everywhere and closes it again, and focus goes back to where it was.
- It is the only place to find commands, not one of several menus on different keys.
- Every action should exist as a control, a shortcut and a command, ideally defined together in the code.
- Matching is fuzzy, over titles and aliases, and a match on an alias shows the command's real name with the alias beside it.
- Each command has a default score, used before anything is typed, and a multiplier that raises or lowers it while searching.
- Commands are hidden only when they make no sense in the current context.

### GitHub

- The palette opens with `Cmd/Ctrl K`, takes its scope from the current page and shows that scope in the input, where `Tab` narrows it and `Backspace` widens it ([GitHub Docs](https://docs.github.com/en/get-started/accessibility/github-command-palette)).
- Navigation and commands are separate modes, and `>` switches to commands ([GitHub Docs](https://docs.github.com/en/get-started/accessibility/github-command-palette)).
- While Markdown is being edited, `Cmd/Ctrl K` makes a link ([GitHub Docs](https://docs.github.com/en/get-started/accessibility/keyboard-shortcuts)), and the palette opens with `Cmd Option K` or `Ctrl Alt K` ([GitHub Docs](https://docs.github.com/en/get-started/accessibility/github-command-palette)).
- People can change the palette's key ([GitHub Docs](https://docs.github.com/en/get-started/accessibility/github-command-palette)).
- GitHub planned to remove the palette and stopped after feedback ([July 2025](https://github.blog/changelog/2025-07-15-upcoming-deprecation-of-github-command-palette-feature-preview/)), then released a rebuilt one, citing barriers for screen reader and keyboard users in the old one ([1 December 2026](https://github.blog/changelog/2026-12-01-a-rebuilt-command-palette-is-now-generally-available/)).
- Its issue keys are close to Linear's: `C` new, `L` labels, `A` assignee, `M` milestone, `O` or `Enter` to open, `G` then a letter to go somewhere ([GitHub Docs](https://docs.github.com/en/get-started/accessibility/keyboard-shortcuts)).
- Its shortcut library ignores keys typed in form fields unless a shortcut is scoped to that field ([source](https://github.com/github/hotkey/blob/main/src/index.ts)), and drops an unfinished sequence after 1.5 seconds ([source](https://github.com/github/hotkey/blob/main/src/sequence.ts)).

### Raycast

- `Enter` runs the first action, and `Cmd/Ctrl K` opens every action for the highlighted item ([Action Panel](https://manual.raycast.com/action-panel)).
- Actions sit in sections until you type, and then become one flat list ([Action Panel](https://manual.raycast.com/action-panel)).
- An action can open a sub-menu, and `Esc` goes back one step ([Action Panel](https://manual.raycast.com/action-panel)).
- Results rank by exact alias, alias prefix, title match, subtitle and keywords, and then by how often and how recently you picked them ([Search Bar](https://manual.raycast.com/search-bar)).
- Learned ranking can be reset per command ([Action Panel](https://manual.raycast.com/action-panel)).

### VS Code

- Its guidelines ask for clear names, a shared category and a shortcut where it helps, and advise against overriding existing shortcuts or using emoji in names ([Command Palette](https://code.visualstudio.com/api/ux-guidelines/command-palette), 15 December 2026).
- A pick with several steps can show the step count in its title, and long flows don't belong in one ([Quick Picks](https://code.visualstudio.com/api/ux-guidelines/quick-picks), 15 December 2026).
- Commands you used come first, newest first, then suggested ones, then the rest by name, and this order holds while you type ([source](https://github.com/microsoft/vscode/blob/main/src/vs/platform/quickinput/browser/commandsQuickAccess.ts)).
- Extensions can hide a command where it doesn't apply ([Command guide](https://code.visualstudio.com/api/extension-guides/command)).
- It draws shortcuts for the person's own keyboard layout ([Keybindings](https://code.visualstudio.com/docs/configure/keybindings)).

### cmdk

- Items filter and sort themselves, take `keywords` as aliases, and a custom `filter` can replace the ranking ([README](https://github.com/dip/cmdk)).
- Nested steps are a stack of pages, where `Escape`, or `Backspace` in an empty input, goes back one ([README](https://github.com/dip/cmdk#nested-items)).
- Its scoring favors runs of matching letters, then starts of words, and tolerates two swapped letters at a heavy penalty ([source](https://github.com/dip/cmdk/blob/main/cmdk/src/command-score.ts)).
- It ignores keys while an input method is composing ([source](https://github.com/dip/cmdk/blob/main/cmdk/src/index.tsx)).
- By default `Ctrl J` or `Ctrl N` moves down and `Ctrl K` or `Ctrl P` moves up inside it ([source](https://github.com/dip/cmdk/blob/main/cmdk/src/index.tsx)).
- On Windows `Ctrl K` is also the usual open and close key, so an app that uses cmdk should turn `vimBindings` off (inference).

### Slack and Notion

- Slack's switcher remembers what each query led to, scores recent picks higher and multiplies by the total count ([Slack Engineering, January 2016](https://slack.engineering/a-faster-smarter-quick-switcher/)).
- A person you picked with one query gets half that score for a different query that also finds them ([Slack Engineering, January 2016](https://slack.engineering/a-faster-smarter-quick-switcher/)).
- Slack now lists `Cmd/Ctrl K` as the key to start a search ([Slack Help](https://slack.com/help/articles/201374536-Slack-keyboard-shortcuts)).
- Notion opens search with `Cmd/Ctrl K` or `Cmd/Ctrl P` ([shortcuts](https://www.notion.com/help/keyboard-shortcuts)) and lists recent pages below the input ([search](https://www.notion.com/help/search)).
- With text selected, Notion's `Cmd/Ctrl K` adds a link instead ([shortcuts](https://www.notion.com/help/keyboard-shortcuts)).

## Accessibility

### WCAG 2.2 SC 2.1.4, Character Key Shortcuts (Level A)

Everything in this list comes from [W3C: Understanding 2.1.4](https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html).

- It covers any shortcut made only of letters, digits, punctuation or symbols.
- One of three things must hold: it can be turned off, it can be remapped to include a key such as `Ctrl` or `Alt`, or it works only while its component has focus.
- `?` counts even though it needs `Shift`, because what matters is the character.
- `G` then `A` counts too, because a sequence of characters is still only characters.
- Lists and menus where a letter jumps to an option are not affected, since that works only while they have focus.
- The risk is an accidental trigger, by keyboard or by speech software that turns words into key presses.
- On Windows, a screen reader in browse mode keeps single keys for itself, so they may never reach the page.

A key that acts on a hovered row can't rely on the focus exception, because hovering isn't focus (inference).
Linear-style keys therefore need a switch, and one that turns off every character key meets the criterion (inference).
Modifier shortcuts and the command menu then remain as the way in, which is how GitHub does it ([GitHub Docs](https://docs.github.com/en/get-started/accessibility/keyboard-shortcuts)).

### The command menu's roles and focus

- The input has `role="combobox"`, `aria-expanded`, `aria-controls` pointing at the list, `aria-autocomplete`, and a label ([APG combobox](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/)).
- The list has `role="listbox"`, and the highlighted option has `aria-selected="true"` ([APG combobox](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/)).
- Focus never leaves the input, and `aria-activedescendant` points at the highlighted option ([APG combobox](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/)).
- Keys that edit text must keep working, so left and right move the cursor in the text, while `Home` and `End` may move in the text or the list ([APG combobox](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/)).
- Linear switched `Home` and `End` in its menu from the list to the text ([June 2025](https://linear.app/changelog/2025-06-12-project-labels)).
- The dialog has `aria-modal="true"` and a label, keeps `Tab` inside, closes on `Escape`, and returns focus to what opened it ([APG dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)).
- Linear's menus have announced the highlighted item to screen readers since [November 2024](https://linear.app/changelog/2024-11-13-improvements-for-slas-templates-and-jira-and-github-issues-sync).

### aria-keyshortcuts

Everything in this list comes from [WAI-ARIA 1.2](https://www.w3.org/TR/wai-aria-1.2/#aria-keyshortcuts).

- It tells assistive technology about a shortcut and does nothing itself, so the key handling is still yours.
- Modifiers come first, joined with `+` and named `Control`, `Alt`, `Shift` and `Meta`, where `Meta` is Command and `Alt` is Option on a Mac.
- A space separates alternatives, as in `Meta+K Control+K`.
- A shortcut is one ordinary key plus any modifiers, so a sequence such as `G` then `I` can't be written in it (inference from the grammar).
- It names the keys pressed, so `?` on a US keyboard is written `Shift+/`.
- It isn't visible, and the spec also asks for a way everyone can find the shortcut.

### Shortcuts are extra, never the only way

Everything in this list comes from [APG: Developing a Keyboard Interface](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/).

- Everything a shortcut does needs a route by ordinary keyboard navigation too.
- Too many shortcuts make the useful ones harder to remember.
- A shortcut for a button should act without moving focus when its target is the thing that has focus, so it can be repeated.

## Keys to leave alone

`Mod` below is `Cmd` on a Mac and `Ctrl` on Windows and Linux.

### Keys a page can't take

| Browser | Kept by the browser                                                                                                | Source                                                                                                                                                                                                                                      |
| ------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chrome  | New tab, new window, new incognito window, close tab, close window, reopen closed tab, next and previous tab, quit | [Reserved command list](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/accelerator_table.cc)                                                                                                                              |
| Firefox | `Mod T`, `Mod N`, `Mod W`, `Mod Shift W`, `Mod Shift P` (private window), and quit                                 | [Key definitions](https://github.com/mozilla-firefox/firefox/blob/main/browser/base/content/browser-sets.inc.xhtml), [how reserved keys are handled](https://github.com/mozilla-firefox/firefox/blob/main/dom/events/GlobalKeyListener.cpp) |

- In Chrome those commands sit on `Mod T`, `Mod N`, `Mod Shift N`, `Mod W`, `Mod Shift W`, `Mod Shift T` and, on Windows and Linux, `Ctrl Tab`, `Ctrl PageUp` and `Ctrl PageDown` ([Chrome Help](https://support.google.com/chrome/answer/157179)).
- Chrome keeps none of them in an installed app's window, and keeps only the full-screen and quit commands in full screen ([source](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/browser_command_controller.cc)).
- `Mod Shift P`, Linear's key for the parent issue on a Mac, therefore can't work in Firefox (inference).
- Safari publishes its shortcuts ([Apple](https://support.apple.com/guide/safari/keyboard-shortcuts-and-gestures-cpsh003/mac)) but doesn't say which a page can override.

### Keys a page can take but mostly shouldn't

| Key                                                                                 | What it already does                                                      | Source                                                                                                                                                      |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Mod L`, `Mod R`, `Mod D`, `Mod F`, `Mod P`                                         | Address bar, reload, bookmark, find, print                                | [Chrome source](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/accelerator_table.cc)                                                      |
| `Mod 1` to `Mod 9`                                                                  | Switch tab                                                                | [Chrome Help](https://support.google.com/chrome/answer/157179), [Apple](https://support.apple.com/guide/safari/keyboard-shortcuts-and-gestures-cpsh003/mac) |
| `Ctrl H`, `Ctrl J`, `Ctrl U`, `Ctrl E` on Windows                                   | History, downloads, page source, search                                   | [Chrome source](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/accelerator_table.cc)                                                      |
| `Ctrl Shift I`, `Ctrl Shift J`, `Ctrl Shift C` on Windows                           | Developer tools                                                           | [Chrome source](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/accelerator_table.cc)                                                      |
| `Ctrl Shift` plus `O`, `B`, `M`, `A` or `D` on Windows                              | Bookmarks manager, bookmarks bar, profiles, tab search, bookmark all tabs | [Chrome source](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/accelerator_table.cc)                                                      |
| `Alt D`, `Alt E`, `Alt F` on Windows                                                | Address bar, browser menu                                                 | [Chrome source](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/accelerator_table.cc)                                                      |
| `Alt ←`, `Alt →` on Windows; `Cmd [`, `Cmd ]`, `Cmd ←`, `Cmd →` on a Mac            | Back, forward                                                             | [Chrome Help](https://support.google.com/chrome/answer/157179)                                                                                              |
| `Cmd H`, `Cmd M`, `Cmd Q`, `Cmd ,`, `Cmd Tab` on a Mac                              | Hide, minimize, quit, settings, switch app                                | [Apple](https://support.apple.com/en-us/102650)                                                                                                             |
| `Alt Tab`, `Alt F4`, `Alt Space`, `Ctrl Esc`, `Ctrl Shift Esc`, and the Windows key | Windows itself                                                            | [Microsoft](https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows)                                                        |
| `Caps Lock` or `Insert` plus a key; `Control Option` plus a key on a Mac            | Screen readers                                                            | [APG: keyboard interface](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/)                                                                    |

- Taking a browser key can be right when your function resembles the browser's, people use it often, they rarely want the browser's version, and there is another way to reach that one ([APG: keyboard interface](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/)).
- `Ctrl K` is Chrome's search key on Windows, with `Ctrl E` and `Ctrl L` as other ways to the address bar ([Chrome Help](https://support.google.com/chrome/answer/157179)), so taking it for a command menu passes that test (inference).

### Keyboard layouts

- Some systems send `AltGr` as `Ctrl` plus `Alt` ([UI Events](https://www.w3.org/TR/uievents/)), so a `Ctrl Alt` shortcut on Windows can fire when someone types a character such as `@` or `€` (inference).
- Digits and punctuation often need a modifier on other layouts, French among them, so letters are the safer choice ([WAI-ARIA 1.2](https://www.w3.org/TR/wai-aria-1.2/#aria-keyshortcuts)).
- Linear had to fix `[` and `]` on Nordic keyboards ([April 2026](https://linear.app/changelog/2026-04-30-releases)) and number shortcuts on non-US ones ([March 2026](https://linear.app/changelog/2026-03-12-ui-refresh)).
- `Option` plus a letter types a symbol on a Mac, so GitHub's library maps those symbols back to the key ([source](https://github.com/github/hotkey/blob/main/src/hotkey.ts)).

## Where the sources disagree

| Question                       | Positions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One menu or several            | Superhuman wants [every command in one place](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/); VS Code gives files, symbols and commands [their own keys](https://code.visualstudio.com/docs/editing/getting-started/userinterface) into one box; GitHub [splits search and commands](https://docs.github.com/en/get-started/accessibility/github-command-palette); Linear has `/` for search and [prefixes in the menu](https://linear.app/docs/search)                     |
| Does use outrank match quality | VS Code puts [used commands first](https://github.com/microsoft/vscode/blob/main/src/vs/platform/quickinput/browser/commandsQuickAccess.ts) even while filtering; Raycast uses it as the [last tie-breaker](https://manual.raycast.com/search-bar); Slack [reorders matches by it](https://slack.engineering/a-faster-smarter-quick-switcher/); Superhuman relies on [weights set by hand](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/) and tracks use only in some lists |
| `Escape` in a second step      | Raycast [goes back one step](https://manual.raycast.com/action-panel), as does [cmdk's example](https://github.com/dip/cmdk#nested-items); the ARIA dialog pattern [closes the dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)                                                                                                                                                                                                                                                       |
| `Cmd/Ctrl K` in an editor      | Linear makes a link [when text is selected](https://linear.app/docs/editor), like [Notion](https://www.notion.com/help/keyboard-shortcuts); GitHub [has another key for the palette](https://docs.github.com/en/get-started/accessibility/github-command-palette); Superhuman uses [a second press](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/)                                                                                                                          |
| Sections while searching       | Raycast [flattens to one list](https://manual.raycast.com/action-panel); VS Code [keeps its headings](https://github.com/microsoft/vscode/blob/main/src/vs/platform/quickinput/browser/commandsQuickAccess.ts)                                                                                                                                                                                                                                                                                       |
| Where the menu opens           | Superhuman wants it [large and central](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/); Linear puts its pickers [next to the control](https://linear.app/changelog/2019-10-07-contextual-command-menu)                                                                                                                                                                                                                                                                      |
| How many shortcuts             | Superhuman wants [one for every action](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/), and Linear covers [almost every one](https://linear.app/now/invisible-details); the ARIA guide says [few are needed](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/) and too many get in the way                                                                                                                                                                     |

### Well supported

Each of these is a count of the sources linked above.

- `Cmd/Ctrl K` opens it: Superhuman, Linear, Slack, GitHub and Notion, while VS Code uses `Cmd/Ctrl Shift P`.
- What the menu offers depends on the context: Linear, Superhuman, GitHub, Raycast and VS Code.
- Fuzzy matching: Linear, Superhuman, Raycast and cmdk.
- Aliases or keywords: Superhuman, Raycast and cmdk.
- Shortcuts shown beside commands: Raycast and Linear, with the ARIA spec asking for a visible way.
- A list of shortcuts on a key: Linear and GitHub on `?`, Slack and Linear on `Cmd/Ctrl /`.
- `G` then a letter to go somewhere: Linear and GitHub.
- `C`, `A` and `L` for create, assignee and labels: Linear and GitHub.
- A second step with a way back: Raycast and cmdk.

### One product's habit

- Acting on the hovered row: only Linear documents it, and it needs a visible highlight and undo to be safe (inference).
- `O` then a letter to choose what to open, and `M` then a letter for relations: Linear.
- Typed prefixes: Linear uses a letter and a space, GitHub uses `#`, `@`, `/`, `!` and `>`, so the idea is shared and the characters are not.
- Hints that teach the shortcut after a click: Linear.
- Scope shown as an editable path in the input: GitHub.
- The matched alias shown in brackets: Superhuman.

## Unconfirmed

- **`S` for status, and `Enter` to open**: only archived Linear docs state them, and no live page was found that does.
- **`Cmd/Ctrl Alt 1` to `9` for a set status**: the [archived page](https://web.archive.org/web/20231225132537/https://linear.app/docs/configuring-workflows) gives it both with and without `Shift`, and a [November 2020 changelog](https://linear.app/changelog/2020-11-25-new-sub-issue-editing-and-saml) says the status shortcuts were remapped without saying to what.
- **Copy, edit, comment and rename keys**: most come from changelogs between 2019 and 2023 and may have moved since.
- **Remind me**: Linear's docs and its June 2025 changelog give different keys.
- **Remove a relation**: it was `Shift M` in [March 2020](https://linear.app/changelog/2020-03-04), which is now the milestone key, and no newer key was found.
- **Set parent on Windows**: Linear's pages print only the Mac key.
- **Go to projects, all issues or cycles**: no Linear page that was read gives their keys.
- **Some issues selected, another one hovered**: the docs say actions apply to the selection, but not what happens to the hovered one.
- **How Linear's menu shows its target, and what `Escape` and `Backspace` do in its second step**: not documented.
- **Recent commands in Linear's menu**: only recent issues and searches are documented, and only for search.
- **Turning off or remapping Linear's character keys**: its [preferences page](https://linear.app/docs/account-preferences) mentions neither, which isn't proof that it can't.
- **Which shortcuts Safari keeps from pages**: Apple's page doesn't say.
- **Other browsers built on Chromium, such as Edge**: their own lists weren't checked.
- **Firefox's published shortcut list**: Mozilla's support page didn't load, so the Firefox row comes from its source code.
- **Chrome and Firefox source** was read on the main branches, which run ahead of the released versions.
- **Nothing was tried in a running app or browser**: all of this is from reading.
