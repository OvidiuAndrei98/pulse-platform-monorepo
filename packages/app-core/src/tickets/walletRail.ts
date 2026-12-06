/** Keep endpoint gutters separate from the full-width clipping viewport. */
export function walletRailGeometry(viewport: number, gutter: number, count: number, gap = 12, peek = 14) {
  const cardWidth = count <= 0 ? 0 : Math.max(1, viewport - 2 * (count === 1 ? gutter : Math.max(gutter, gap + peek)));
  const stride = cardWidth + gap;
  const contentWidth = count > 0 ? 2 * gutter + count * cardWidth + (count - 1) * gap : 0;
  const maxOffset = Math.max(0, contentWidth - viewport);
  const offsets = Array.from({ length: count }, (_, index) => {
    if (index === 0) return 0;
    if (index === count - 1) return maxOffset;
    return Math.max(0, Math.min(gutter + index * stride + (cardWidth - viewport) / 2, maxOffset));
  });
  return { cardWidth, stride, offsets, maxOffset };
}

export function nearestWalletCard(offset: number, offsets: readonly number[]) {
  let best = 0, distance = Infinity;
  for (let index = 0; index < offsets.length; index++) {
    const difference = Math.abs(offset - offsets[index]!);
    if (difference < distance) { best = index; distance = difference; }
  }
  return best;
}

type WalletRailStorage = {getItem: (key:string)=>string|null; setItem: (key:string,value:string)=>void};
const rememberedEvents=new Map<string,string>();
const storageKey=(owner:string)=>'spottr.wallet.profile-event.v1:'+owner;

export function readWalletRailSelection(owner:string, storage?:WalletRailStorage) {
  try { return rememberedEvents.get(owner)??storage?.getItem(storageKey(owner))??undefined; }
  catch { return rememberedEvents.get(owner); }
}

export function rememberWalletRailSelection(owner:string, eventId:string, storage?:WalletRailStorage) {
  if(rememberedEvents.get(owner)===eventId)return;
  rememberedEvents.delete(owner);
  rememberedEvents.set(owner,eventId);
  if(rememberedEvents.size>32){
    const first=rememberedEvents.keys().next().value;
    if(first)rememberedEvents.delete(first);
  }
  try {storage?.setItem(storageKey(owner),eventId);}catch { /* Storage can be disabled. */ }
}
