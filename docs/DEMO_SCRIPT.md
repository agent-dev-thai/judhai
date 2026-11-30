# Demo script

Status: 2026-11-29 · for the 2026-11-30 demo · under 3 minutes, one thread

This is the script from [`spec/04-build-plan.md`](spec/04-build-plan.md#demo-script), with the plan flow ([decision 22](spec/README.md#decisions), [Flow D](spec/02-ux.md#flow-d--plan)) as step 3 and a report from the same family as step 4. Run it at `/th/chat` on the deployed build.

## Persona

**May, 36.** She works in an office in Bang Na, has one young child, and looks after her mother, who is 68. Every visit to a government office costs her a day of leave. Her problem is not finding an answer; it is not knowing what to do first, so she makes the same trip twice.

Say this in one sentence before step 3. It is the reason the plan exists.

## Steps

| # | Time | Do | Point at and say |
| --- | --- | --- | --- |
| 1 | 10 s | **Home.** | The coverage number: this many official websites, one box. |
| 2 | 20 s | **Ask, national.** A common national task, chosen in rehearsal from the breadth evals. | A `.go.th` citation and the as-of date. First step to cut if the run is long. |
| 3 | 75 s | **Plan.** See below. | One question back, one search per task, one plan ordered by when to act. |
| 4 | 30 s | **Report.** See below. | One report, routed to the right office. |
| 5 | 20 s | **Status.** Type `เรื่องที่แจ้งไว้ถึงไหนแล้ว`. | CaseTimeline in plain Thai. |
| 6 | 10 s | **Switch to English** and ask one short question. | The reply comes back in English, translated from Thai sources. |
| 7 | 15 s | **Close.** | Routing accuracy and the coverage number, each with its eval set size. |

### Step 3: the plan

1. Say: "May's mother had a stroke. The hospital says she can go home in a day or two."
2. Type: `แม่ป่วยเส้นเลือดสมอง ใกล้ออกจาก รพ. ต้องดูแลที่บ้าน ต้องทำอะไรบ้าง`
3. The assistant asks one question back, for example `ขอถามก่อนวางแผน: แม่ใช้สิทธิรักษาพยาบาลแบบใด`, with chips such as บัตรทอง, ประกันสังคม, สวัสดิการข้าราชการ, ไม่แน่ใจ. Say: "It asks the one thing that changes the plan, and nothing else." Tap **บัตรทอง**.
4. The searching list appears with 4 to 6 tasks, for example health-scheme home care, the disability card, the disability allowance, district services and carer tax relief. Each ticks off. Say: "It is not searching once. It is working through each agency."
5. The plan appears under time headings (for example **ก่อนออกจากโรงพยาบาล**, **เมื่อได้บัตรคนพิการ**, **ตอนยื่นภาษี**), each step cited, ending with a **เตรียมไว้** line of documents to prepare. Point at the citations from different agencies (nhso.go.th, dep.go.th, bangkok.go.th, rd.go.th).
6. Point at the carer-on-the-card step and say the key line:

   > When you apply for your mother's disability card, have yourself named as her caregiver on the card. The tax deduction for caring for a disabled person needs the caregiver's name on that card.

   Knowing it in advance saves a return trip to amend the card. That is what a plan does and a single answer does not.

### Step 4: the report

1. Say: "When May takes her mother home, the wheelchair cannot get past the pavement."
2. Type: `ทางเท้าหน้าบ้านทรุด รถเข็นแม่ผ่านไม่ได้`
3. If no district is set yet, the assistant asks `ปัญหาอยู่ในเขตไหน`. Pick **บางนา**.
4. A ReportSplitCard drafts one case (checked live on 2026-11-29): ทางเท้าชำรุด / ทรุด → สำนักงานเขตบางนา, with an ETA marked as mock and an "unverified rule" tag. Tap **ส่งเรื่อง (จำลอง)**. Say the pitch line: "แจ้งครั้งเดียว ถึงคนที่ใช่". Do not tap the reason: this rule has no source to show yet.

A just-submitted case only shows "received", so step 5 uses the pre-aged mock report from `make seed`, through its fallback chip if needed.

## What to say on stage, and what not

Only say facts that were checked against our own index (items marked [index] in `docs/demo-workflow.md` on branch `docs/demo-workflow`):

- The caregiver must be named on the disability card to claim the deduction for caring for a disabled person (dep.go.th, disabled-person ID card page).
- The disability allowance needs a valid disability card and is applied for at the district office where the person is on the house registration (BMA district pages and service manual).
- NHSO's hotline 1330 can arrange transport for a bed-bound patient (nhso.go.th).

**Do not say** "get the disability certificate before she leaves hospital". For a physical disability after a stroke, certification may have to wait until the condition is stable, and the index does not confirm the timing. If the plan itself puts the certificate under **ก่อนออกจากโรงพยาบาล**, do not point at that step.

## If something goes wrong

| What happens | What to do |
| --- | --- |
| The carer-on-the-card step is missing from the plan | Say the key line out loud anyway; it is checked against dep.go.th |
| The plan has fewer tasks or one agency is missing | Carry on; point at the citations that are there |
| The planner fails | The assistant gives the ordinary cited answer. Point at the citations and move on |
| The plan takes long to appear | Talk over the searching list: one search per agency |
| No question back | Carry on; the plan still appears |

Rehearse twice on the deployed build before going on stage. The live wording changes from run to run; the shape (question back, searching list, time headings, citations from several agencies, **เตรียมไว้** line) does not.
