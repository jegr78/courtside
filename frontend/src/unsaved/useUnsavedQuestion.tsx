import { useState } from "react";
import { UnsavedChangesQuestion } from "./UnsavedChangesQuestion";
import { useUnsavedChanges } from "./registry";

/** Asks before a step within one page drops a form whose mark is held, and takes the step at once otherwise. */
export function useUnsavedQuestion() {
  const { holds } = useUnsavedChanges();
  const [asked, setAsked] = useState<{ marks: string[]; step: () => void }>();

  function ask(marks: string[], step: () => void) {
    if (marks.some(holds)) setAsked({ marks, step }); else step();
  }

  const count = asked?.marks.filter(holds).length ?? 0;
  // The work was saved while the question stood, so there is nothing left to ask about.
  if (asked && count === 0) setAsked(undefined);

  const question = asked && count > 0 && <UnsavedChangesQuestion count={count} stay={() => setAsked(undefined)}
    discard={() => { asked.step(); setAsked(undefined); }} />;
  return { ask, question };
}
