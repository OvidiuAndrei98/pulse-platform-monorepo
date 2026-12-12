export function studioDraftPrefix(account: string) {
  return "spottr.studio.eventDraft.v1." + encodeURIComponent(account) + ".";
}
