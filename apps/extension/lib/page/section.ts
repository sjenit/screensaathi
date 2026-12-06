// Finds a short context label for an element: nearest dialog/menu, landmark or heading above it.
import { explicitName } from './accessibleName';
import { isHidden, truncate, visibleText } from './dom';

const HEADINGS = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
const CONTAINERS: Record<string, string> = {
  dialog: 'Dialog', alertdialog: 'Dialog', menu: 'Menu', listbox: 'List',
  navigation: 'Navigation', banner: 'Header', contentinfo: 'Footer', complementary: 'Sidebar',
};
const TAG_ROLES: Record<string, string> = {
  DIALOG: 'dialog', NAV: 'navigation', ASIDE: 'complementary',
};

function containerRole(el: Element): string | null {
  return el.getAttribute('role') ?? TAG_ROLES[el.tagName] ?? null;
}

function precedingHeading(container: Element, target: Element): string {
  let found = '';
  for (const h of container.querySelectorAll(HEADINGS)) {
    if (h.contains(target)) continue;
    // Stop at the first heading that comes after the target.
    if (!(h.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
    if (!isHidden(h)) found = visibleText(h);
  }
  return found;
}

export function sectionOf(el: Element): string | undefined {
  for (let node = el.parentElement; node && node !== el.ownerDocument.body; node = node.parentElement) {
    const role = containerRole(node);
    const fallback = role ? CONTAINERS[role] : undefined;
    if (fallback) return truncate(explicitName(node) || fallback, 60);
    const heading = precedingHeading(node, el);
    if (heading) return truncate(heading, 60);
  }
  return undefined;
}
