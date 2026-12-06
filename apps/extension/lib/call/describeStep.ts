// Plain-words text for consent steps, using labels from the latest page map.
import type { PageMap, Step } from '../protocol';

export function describeStep(step: Step, page: PageMap | null): string {
  const el = page?.elements.find((e) => e.id === step.element_id);
  const name = el?.label ? `“${el.label}”` : 'the field';
  switch (step.op) {
    case 'click':
      return `Click ${el?.label ? name : 'the button'}`;
    case 'type':
      return `Type “${step.text}” in ${name}`;
    case 'select':
      return `Choose “${step.value}” in ${name}`;
    case 'check':
      return `${step.checked ? 'Tick' : 'Untick'} ${el?.label ? name : 'the checkbox'}`;
  }
}
