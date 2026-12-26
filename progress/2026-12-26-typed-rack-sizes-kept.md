# 2026-12-26: Typed rack sizes are kept when another shape is tapped
- Asked: the gap left by the admin setup fixes (PR 189): sizes typed for a rack were lost when another shape on the floor plan was tapped.
- Why it was so: no reason was written down. The check that expected it dates from when **Save rack** was the only way to save a rack.
- Done: what is typed for a rack or shelf is kept until the floor plan's **Save** or **Cancel**, like any other change to the plan. Save saves every rack typed in; one that can't be saved is opened, with what's wrong beside it.
- To give up a mistake: the rack's form, opened again, says it isn't saved yet and has **Put back the saved sizes**. **Cancel** drops everything, and now asks first when rack sizes were typed.
- A box left with text that isn't a number starts again from what's saved.
- Evidence: see the pull request.
- Not tested: a real laptop or phone.
