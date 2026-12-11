# UX laws

Read this when you are deciding what goes on a screen, in what order, and what
the user does next. Not when you are picking colours: that is
`design-style-guide.md`.

These are established findings about how people use interfaces, collected at
[lawsofux.com](https://lawsofux.com). They are not VibeKit inventions and they
are not opinions. What follows is each one turned into something you can
actually build and actually check, because a law you cannot test is a poster,
not a rule.

Where one of these disagrees with the project's own `design-style-guide.md`,
the project wins.

## The short version

| Law | The build rule | How you check it |
|---|---|---|
| Jakob | Use the pattern the user already knows | Name the app you copied the pattern from. If you cannot, you invented it |
| Hick | One filled button per screen | Screenshot it and count filled buttons |
| Fitts | 44px targets, primary action in the thumb zone | Measure the smallest tappable box at 375px wide |
| Von Restorff | Exactly one element breaks the pattern | Squint at the screen: what do you see first? Is it the thing you wanted? |
| Doherty | Acknowledge the press in under 100ms | Throttle the network to Slow 3G and click. Did anything move? |
| Miller | Over 7 fields splits into steps | Count the fields in the longest form |
| Goal gradient | Progress never starts at zero | Open step one of every multi-step flow |
| Aesthetic usability | The polish pass is scheduled, not left over | `pre-design-review.md` ran and its Criticals are closed |
| Peak end | The last screen of a flow is designed | List every flow's final screen. Any generic ones? |

## 1. Jakob's law

People spend most of their time on other apps, so they expect yours to work
the same way.

**Build:**
- Dashboards: nav on the left, account menu top right, content centre. Not the
  reverse, not a bottom bar on desktop.
- Tables: search top left, filters top right, pagination bottom, row actions
  at the end of the row.
- Auth: email and password, with OAuth buttons above the divider, "forgot
  password" under the password field.
- Checkout: cart, then address, then payment, then confirmation. Never reorder
  these.
- Keyboard: `Cmd/Ctrl+K` opens search. `Esc` closes the top layer. Clicking the
  logo goes home. `Enter` submits a single-field form.

**The trap:** making it "ours" by moving the primary navigation somewhere
unusual. That reads as original to the person who built it and as broken to
everyone else.

**In VibeKit:** this is most of why rule 8 exists. A primitive from
`jb-components.md` is already the conventional pattern, reviewed by people who
have seen the convention. Installing it is cheaper than reinventing it and it
is also more correct.

## 2. Hick's law

Decision time rises with the number and complexity of choices.

**Build:**
- **One filled button per screen.** Everything else is outline, ghost, or a
  text link. Two filled buttons means you have not decided what the screen is
  for.
- Top-level navigation: 7 items maximum. Past that, group them.
- Forms: the common path is visible, everything else is behind "Advanced" or
  "More options".
- Over 5 options in a select becomes a searchable combobox. Scanning 40 items
  is a cost; typing three letters is not. (This is rule 15.)
- Empty states offer exactly one next action, not a menu of three.
- Destructive actions are never presented as a peer of the primary action.

**How you check it:** take a screenshot. Count the solid, filled, accent
coloured buttons. More than one on a screen is a finding.

## 3. Fitts's law

Time to hit a target depends on its size and its distance.

**Build:**
- Minimum **44 by 44 CSS pixels** for anything tappable, including icon only
  buttons, table row actions, chips and close buttons. The icon inside can be
  16px; the hit area cannot be.
- On mobile, the primary action sits at the **bottom** of the viewport, inside
  the thumb arc, not at the top of a long scroll. A `sticky bottom-0` action
  bar is correct for forms, checkouts and wizards.
- Destructive and primary actions are never adjacent. Separate them with space
  and with visual weight, or move the destructive one into an overflow menu.
- Edges and corners are infinitely large targets in effect. Full width buttons
  on mobile are good, not lazy.

```tsx
// Icon-only button: the icon is 16px, the target is 44px.
<button
  type="button"
  aria-label="Delete row"
  className="inline-grid h-11 w-11 place-items-center rounded-md ..."
>
  <Trash2 className="h-4 w-4" />
</button>
```

**The trap:** `h-10` buttons and `py-1` chips. They look correct on a desktop
screenshot and fail under a thumb. Check at 375px wide before you call it done.

## 4. The Von Restorff effect

The item that differs from its neighbours is the one that gets remembered.

**Build:**
- Choose, per screen, the **one** element that should be remembered, and let
  only that one break the pattern: the primary action, the active nav item, or
  a single headline number.
- The saturated accent colour is reserved for that element. This is why rule 20
  allows one accent per project. If every card has a coloured border, the
  border carries no information.
- A pricing page's featured tier, a dashboard's one headline metric, an empty
  state's single call to action. One each.

**The trap:** emphasising everything. Three highlighted cards means no
highlighted card, and it reads as indecision rather than as design.

**Accessibility note:** colour cannot be the only difference. Pair it with
size, weight, position or an icon, or the distinction does not exist for
everyone.

## 5. The Doherty threshold

Productivity rises sharply when the system responds in under 400ms. Below
about 100ms, a response reads as instantaneous.

**Build:**
- **Every press is acknowledged within 100ms by something local that does not
  wait for the network.** `active:scale-[0.98]`, a pressed state, an immediate
  spinner inside the button. A click that produces nothing while a request is
  in flight reads as a broken button and gets clicked again.
- Mutations are optimistic where the failure is recoverable: update the UI,
  then reconcile. React Query's `onMutate` is the hook for this.
- Page level loads show **skeletons that match the final layout**, not a
  centred spinner. A skeleton communicates what is arriving.
- Every dynamic route segment has a `loading.tsx`.
- Over one second needs real progress, not an indeterminate bar: a count, a
  percentage, a step name.
- Prefetch on the paths people actually take. See `references/nextjs-16.md`.

**Numbers to hold:** 100ms press feedback. 400ms to a perceived result. Past
1s, show progress. Past 10s, let them leave and come back.

**In VibeKit:** this is the `loading` entry in the eight-state contract in
`pre-design-review.md`. It is also the one most often skipped.

## 6. Miller's law

People hold roughly four to seven items in working memory at once.

**Build:**
- A form over **7 fields** splits into steps. Each step is one coherent idea
  ("who you are", "where it ships", "how you pay").
- Within a step, group fields into labelled fieldsets of three to five.
- Tables default to 5 to 7 columns. The rest go behind a column toggle, not
  into a horizontal scroll.
- Navigation groups hold 5 to 7 items under a heading.
- Never make someone carry a value from one screen to the next in their head.
  If they need the order number on step three, put it on step three.

**The trap:** the 22 field "create project" form that exists because every
field was easy to add.

## 7. The goal-gradient effect

People accelerate as they approach a goal, and the perceived distance to the
goal is what drives it.

**Build:**
- Multi-step flows show progress, and **step one is never zero percent**.
  Creating the account was a step: credit it.
- Say "2 of 4", not "step 2". A bounded count is a short distance; an unbounded
  one is unknown.
- Onboarding checklists open with at least one item already ticked.
- Profile or setup completeness meters start above zero and name the next
  single action to raise them.
- Show the remaining work, not the work done, when the remainder is small:
  "one step left" beats "75% complete".

**The trap:** an empty bar on the first screen. It reads as "this will take a
while" at exactly the moment people decide whether to continue.

## 8. The aesthetic usability effect

People perceive attractive interfaces as easier to use, and they are more
tolerant of minor problems in them.

**Build:**
- The polish pass is a scheduled phase, not whatever time is left. Consistent
  spacing scale, one type scale, real content, real images (rule 19), and all
  eight interaction states.
- This is the whole reason `design-style-guide.md` is generated per project and
  `pre-design-review.md` exists as a gate.

**The warning, which matters more than the rule:** it cuts both ways. A
good looking screen hides real usability faults from you and from anyone you
show it to. So an attractive screen still gets the full review. "It looks fine"
is not evidence, and `references/review-evidence.md` says why.

## 9. The peak end rule

People judge an experience by its most intense moment and by how it ended,
not by the average.

**Build:** design the **last screen of every flow**, by name. List them:
- Sign up ends on the thing they came for, with their own data already in it.
  Not an empty generic dashboard.
- A successful payment shows what was bought, the receipt, and the one next
  action.
- The final onboarding step states what they now have, in their words, not
  "Setup complete".
- Deleting something offers **undo** for a few seconds rather than a bare
  "Deleted".
- An error ending is still an ending: say what happened, what was kept, and
  what to do next.

**The trap:** a flow that ends on a toast and a redirect to an empty list. The
toast is gone in four seconds and the last thing they remember is emptiness.

**And the peak:** give each flow one moment worth remembering. Usually it is
the first time the product does the thing it promised with the user's own data
in it. Put design effort there rather than spreading it evenly.

## The audit, per screen

Run this on any screen before you call it done.

- [ ] I can name the app whose pattern this follows.
- [ ] Exactly one filled button.
- [ ] Nothing tappable is under 44 by 44 px at 375px wide.
- [ ] On mobile, the primary action is reachable by thumb without scrolling up.
- [ ] Squinting, the first thing I see is the thing I wanted seen.
- [ ] Clicking the primary action changes something visible within 100ms,
      with the network throttled.
- [ ] No form on this screen has more than 7 fields.
- [ ] If this screen is in a flow, the progress indicator is not at zero.
- [ ] If this screen ends a flow, it shows the user's own result and one next
      action.
