# Request desk, Phase 2: knowledge

Status: approved and built. Date: 2026-12-15.

Items marked **(proposed)** were filled in while writing this document. Everything else was agreed in conversation.

## Why

Part_B.pdf, problem 2: "Operational knowledge (vendor relationships, tenant history, invoicing exceptions, property quirks) lives in the memory of specific individuals rather than in systems. Absence, leave, or resignation creates immediate operational gaps."

So two things must become true:

1. What people know about a property is written down where the next person will look.
2. When someone is away or leaves, a colleague can take over their work without calling them.

The user's idea, in short: one page per property that holds everything about it, including a log, so anyone can see what a person was doing with that property.

## Goals

- A property page shows its quirks, tenants, vendors, invoicing exceptions, people and full history.
- Each property has a main person and a backup.
- Vendors have their own list and page.
- Knowledge is captured during normal work, mainly when a request is finished.
- The knowledge shows up on the request page, where it is needed. This connects problem 2 to problem 4.
- One person's work can be handed to a colleague in one step.
- Everything works without a key or account, as in Phase 1.

## Not in this phase

- AI-suggested notes, document upload, a chat assistant. **(proposed)** Staff write notes themselves.
- Adding or deleting properties, tenants and staff. A firm would import these. **(proposed)**
- Owners and concierges as contacts. They go in notes.
- Actual invoices and payments. Only the exceptions are recorded.
- Planning an absence that starts later. It starts when it is saved. **(proposed)**

It would be a failure if staff had to fill in long forms, or if the log had to be written by hand.

## Approaches considered

| Approach | Trade-off | Result |
|---|---|---|
| Knowledge on the request page only | Smallest. Absence is covered only indirectly. | Not chosen |
| Property page with everything, plus handover | More screens, but answers both halves of the problem. | **Chosen by the user** |
| Separate handover page per person | Repeats what the property page shows. | Replaced by the person filter and Hand over button on Properties |

## The words we use

The screens say **Vendor** everywhere, as the brief does. This includes the old "Contractor" field and "On hold: waiting for vendor". Stored values and code names (`contractors`, `contractor_id`) stay as they are. **(proposed)**

## Screens

All screens follow design F and reuse the existing parts: cards, tables, filter bubbles, dialogs and loading skeletons.

Sidebar: Dashboard, Requests, **Properties**, **Vendors**, Alerts, Outbox.

### 1. Properties (`#/properties`)

A table: property and address, tenants, main person, backup, vendors, open requests. A click opens the property.

- Search is at the right end of the filter row. It covers the reference, address, city, people, tenants and their phone numbers, vendors, the three facts and all notes. A match the table does not show is named, such as "Heating: Gas boiler". When the filters hide matches, a line above the table links to them. Requests, Vendors, Alerts and Outbox search the same way.
- Bubbles with counts, like on Requests **(proposed)**:
  - **All**
  - **No backup**: nobody covers when the main person is away.
  - **Missing details**: access, shut-offs or heating is empty.
  - **Known by one person**: everyone who finished a request or wrote a note there is the same person. Notes about its tenants count.
  - **Nothing recorded**: nobody has finished a request or written a note there.
- Person filter: properties where that person is main or backup.
- Filters are kept in the address, like on Requests.

When a person is chosen, a strip above the table shows their situation and the handover button:

```
Ana Costa   Main for 22   Backup for 6   5 open requests       [Hand over]
```

The open requests number links to the Requests page, filtered to that person. For this, the Assignee filter there also lists each staff member by name.

### 2. Property page (`#/property/14`)

```
LIS-014   Rua da Prata 12, Lisboa                          [+ Add note]
Main person: [Ana Costa v]   Backup: [Javier Ruiz v]
--------------------------------------+---------------------------
PROPERTY QUIRKS                [Edit] | VENDORS   [Attach vendor]
Access:    key safe by the door       | Fixa Lda, heating
Shut-offs: under the kitchen sink     | 2 jobs here, 3 weeks ago
Heating:   boiler, reset button left  |--------------------------
Note: radiator valve is stiff         | TENANTS
--------------------------------------| Marta Silva, Portuguese
OPEN REQUESTS                         | Infant at home
("No open requests" when none)        |--------------------------
#52 No heating since last night       | INVOICING EXCEPTIONS
    Urgent   New                      | Owner approves over €200
--------------------------------------|
LOG      [Everyone v] [Everything v]  |
22 Nov  Ana   Request #41 done:       |
              replaced thermocouple   |
22 Nov  Ana   Note: valve needs       |
              replacing next visit    |
```

- **People:** one main person and one backup, both staff. They must be different people. Either can be empty. Anyone can fill an empty place. Only that person or a team lead can replace or remove someone, the same rule as for handover. **(proposed)**
- **Property quirks:** the three facts can be edited. An empty one says "Not recorded yet".
- **Vendors:** attach from the vendor list, or detach. Detaching never removes past jobs.
- **Tenant history:** "2 past requests" opens a list of what the tenant reported before and how each was fixed, with the vendor, who handled it and the date. Newest first. Open requests and merged duplicates are left out.
- **Invoicing exceptions:** the property's own, plus those of its attached vendors, marked with the vendor's name. **(proposed)**
- **Every note** shows who wrote it and when.

### 3. The log

The log fills itself. It joins, newest first:

- What people did on this property's requests: received, assigned, status, priority, vendor, merged, done with what was done. Automatic steps such as ranking and sent replies are left out. **(proposed)**
- Notes added and removed: those about the property or its tenants, and any note written while finishing a request here, including vendor notes. **(proposed)**
- Changes to the property: people, vendors attached or detached, and facts, with the old and new value.

It can be filtered by person and by kind (Requests, Notes, Changes). Choosing Ana shows what Ana did here. If a request is moved to another property, its entries move with it. **(proposed)**

### 4. Vendors (`#/vendors` and `#/vendor/3`)

- **List:** name, trade, cities, phone, number of properties, jobs done, last job. Search and a trade filter. **Add vendor** button.
- **Vendor page:** contact details (editable), notes, invoicing exceptions, attached properties, and past jobs with property, date, what was done and who handled it. Removed notes are kept in a closed "Removed notes" section, because a vendor has no log. **(proposed)**
- Name, trade and cities are required, plus a phone or an email. **(proposed)**

### 5. Request page (changes)

- The property card links to the property page and shows the main person and backup, the three facts, and the property and tenant notes. It also shows the invoicing exceptions of the property and of the chosen vendor.
- A new card, **Fixed here before**: up to 3 finished requests at this property in the same category, with what was done, the vendor, who handled it and when. It is hidden when there are none.
- The Vendor list shows vendors attached to this property first.
- Choosing a vendor on a request attaches it to the property. So does linking a property to a request that already has a vendor. Removing the vendor from the request does not detach it. **(proposed)**

### 6. Mark as done (change)

Below "What was done?" there is one optional field: **Anything the next person should know?** Writing in it requires choosing what it is about: Property, Tenant, Vendor or Invoicing. Property is chosen at first. The note is saved with a link to the request. Invoicing here means the property's; a vendor's own billing exceptions are added on the vendor page. **(proposed)**

Tenant and Vendor are offered only if the request has one. The field is hidden if no property is matched. **(proposed)**

## Notes

- Four types: **Property, Tenant, Vendor, Invoicing**.
- A property note belongs to a property, a tenant note to a tenant, a vendor note to a vendor. An invoicing note belongs to a property or a vendor.
- 3 to 1000 characters. Everyone can add one, from the property page, the vendor page or Mark as done.
- Notes are not edited. A wrong or old note is removed and a new one added. Anyone can remove one. It leaves the cards but is never lost: the property log, or the vendor page, keeps it with who removed it. **(proposed)**

## Handover

The **Hand over** button opens a dialog:

```
Hand over Ana Costa's work
To: [Javier Ruiz v]
[x] 5 open requests
[ ] 28 properties (main or backup)
                                   [Cancel] [Hand over]
```

- Handing over is for good. For leave, see Away and back. For a resignation, tick both.

## Away and back

Added 2026-12-17, approved by the user. On **Properties**, choose a person and click **Mark as away**: the first day back, and who covers. The suggested colleague is the backup at most of that person's properties. Only the person or a team lead can do this.

- **Nothing is moved.** The app keeps who is away, who covers and until when, and works out the rest each time. On the first day back everything is the person's again by itself. **Back now** ends it early.
- **One colleague covers everything.** Backups differ per property and some have none, so one name leaves no gaps. **(proposed)**
- **Requests:** the cover sees them in their own lists, marked with who covers, and may reassign them.
- **New requests** at properties where the person is the main person become theirs at once, so the cover sees them too. At other times new requests start unassigned, as before.
- **Decisions** waiting for the person go to the cover. This includes a team lead's, but the cover can't change rules. Covering never lets anyone answer their own question.
- **If the cover goes away too,** their cover takes both. Someone who is away can't be chosen.
- **On return** the dashboard shows **While you were away**: each request a colleague touched, with the last thing done, until the person clicks **Got it**.
- The new person takes Ana's place as main or backup. If they already had the other role there, they become main and the backup is left empty. Nobody is ever both. **(proposed)**
- Only Ana or a team lead can do this, which matches the current rule for reassigning requests.
- It all happens or none of it does. Every move is written to the logs.
- Afterwards, the screen says what moved and how many properties now have no backup.

## Sample data

- Main persons follow the city: Ana in Lisbon and Porto, Javier in Madrid and Valencia, Carmen for a few in each country. Finished requests are handled mostly by the main person, so the history makes sense. **(proposed)**
- About 10 properties have no backup.
- Past requests are spread over most properties. Today they land on only 7 of the 50. A few properties keep nothing recorded, and a few are known by one person, so each bubble has something to show.
- Vendors are attached where they have done a job.
- Around 8 invoicing exceptions. Existing notes that are really about money, such as "Owner wants to be told before any job over €300", become invoicing notes.
- LIS-014 is the showcase: facts, notes, an invoicing exception, Fixa Lda with two past jobs, and an open heating request.

## Technical notes

- No new packages.
- Database, version 3 (an old demo database is rebuilt, as before):
  - `properties`: main and backup person.
  - New table linking properties and vendors.
  - `notes`: a mark for invoicing, plus removed when and by whom.
  - `activity`: an entry belongs to either a request or a property.
- The log is read from `activity` and `notes`. There is no separate log table, so it can't disagree with them.
- Existing triage behaviour does not change. The existing tests pass, updated only for wording and sample data.
- No new outside services, so no new mocks. Property, tenant and vendor records sit behind the database layer (`repos.js`), which is where a firm's own property system would connect later.

### Left to the builder

Endpoint names, file layout, exact wording, table column widths, and how the page looks on a narrow screen (cards stack in one column).

## Done when

With no key and no accounts, a reviewer can:

1. Open Marta Silva's heating request and see the boiler details, the stiff valve, and that Fixa Lda fixed the same problem about three weeks ago.
2. Choose Fixa Lda, mark the request as done, and add "Valve must be replaced next time" as a property note.
3. Open LIS-014 and find the note under quirks, and both the note and the finished request in the log.
4. Filter the log by Ana and see only what Ana did.
5. Open Vendors, open Fixa Lda, and see its notes, properties and past jobs.
6. On Properties, choose Ana and see what she looks after. Acting as Carmen, hand over her open requests to Javier and see them under his name.
7. Use **No backup** and **Known by one person** to see where the firm is at risk.

Automated tests cover notes and their types, attaching vendors, the log and its filters, each bubble, who may change people, handover including the backup rule and who may do it, and that a failed handover changes nothing. The README walkthrough is updated and the full demo still fits in 10 minutes.
