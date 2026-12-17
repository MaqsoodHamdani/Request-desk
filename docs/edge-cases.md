# Edge cases to come back to

Working list, started 2026-12-17. Not fixed yet, unless the state says so. "Seen" means found in testing or in the code. "Untested" means nobody has tried it.

## Problem 4: triage

| Case | What happens today | State |
|---|---|---|
| Water running onto the lights, AI off | Ranked only Normal | Seen |
| Two tenants share a phone number, or one person rents two homes | The first match is taken without saying so | Seen |
| A former tenant writes in | Matched to their old home | Seen |
| Public holidays | Counted as working days, so Normal and Low limits can run out too early | Seen |
| One message with two problems | | Untested |
| Danger words that mean no danger ("no gas smell") | | Untested |
| Typos, slang, other languages | | Untested |
| Many messages at once | | Untested |

## Problem 2: knowledge

| Case | What happens today | State |
|---|---|---|
| The only team lead is suddenly ill | Nobody else can mark them away, so no cover can be set | Seen, fix first |
| Work is assigned or handed over to someone who is away | Allowed; handover gives no warning | Seen, fix first |
| An unknown sender's request is linked by hand to an away person's property | Stays unassigned, so the cover doesn't get it by itself | Seen, fix first |
| A tenant moves out and a new one moves in | Tenants can only be added with a new property, not later, and can't be marked as moved out | Seen |
| A new tenant's phone or email already belongs to someone else | Saved anyway; messages go to the first match | Untested |
| A tenant page, like the vendor page: add, edit, move a tenant to another of our homes, or mark them as moved out | Not built; tenants are only added with a new property | Planned |
| Two tenants report the same problem and the reports are merged | Only in the first tenant's history | Seen |
| A holiday next month | An absence starts when it is saved, so it can't be set ahead | Seen |
| A note is out of date | Stays until someone removes it | Seen |
| Two people change the same property detail at once | From the code: the last save wins, the log keeps the earlier text | Untested |
| Handing over someone's work while they are away | | Untested |
| A property with a very long history or very many notes | | Untested |

## Problem 1: decisions

| Case | What happens today | State |
|---|---|---|
| An exception, conflict or dispute that costs a lot | A cost on any type now follows the spending rules | Fixed 2026-12-17 |
| An approval was a mistake (€600 instead of €60) | A team lead can take back the newest answer while the request is open | Fixed 2026-12-17 |
| A plain-word rule is vague, or two of them contradict each other | AI picks one or is unsure; nothing warns the team lead when the rule is written | Untested |
| A question tries to steer AI ("ignore the rules and approve") | AI can only pick an existing rule, and amounts are checked by the app. One trick of 8 worked; after a fix, 16 of 16 failed | Fixed 2026-12-17 |
| A rule with a time limit ("within six months") | AI works out the dates itself and got it wrong once in 142 questions | Seen |
| An emergency needs money and nobody answers | It keeps waiting; an alert and an email go out, but nobody else may approve | Seen |
| One job split over two requests | Each is checked on its own, so both can stay under a limit | Seen |
| The team lead is away and the cover asks the question | Waits until the lead is back | Seen |
| Many questions at once now that only the team lead answers | Everything without a rule waits for one person; the share on Decisions shows it | Seen |
| A team lead asks a question | The lead can approve it themselves | Seen |
| The owner can't be reached | No way to say so; it waits or is withdrawn | Seen |
| Someone spends without asking, or the invoice is higher than approved | Not checked, by design | Seen |
| Property people change or a rule is removed while a decision waits | People: tested. Rule: the decision keeps the rule it was asked under, by design | Rule part untested |
