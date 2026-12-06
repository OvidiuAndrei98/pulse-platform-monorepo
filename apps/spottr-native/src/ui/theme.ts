import tokens from '../../../../packages/design-system/tokens.json';
export {tokens};
// A running Metro can serve the old JSON module after updating its TS consumer.
const profilePanel = tokens.colors.profilePanel ?? '#1c1c1e';
export const colors = {bg:tokens.colors.background,surface:tokens.colors.surface,profilePanel,raised:tokens.colors.raised,text:tokens.colors.text,muted:tokens.colors.muted,accent:tokens.colors.brand,line:tokens.colors.border,danger:tokens.colors.danger,action:tokens.colors.action,actionHover:tokens.colors.actionHover,onAction:tokens.colors.onAction,focus:tokens.colors.focus,focusHalo:tokens.colors.focusHalo,overlay:tokens.colors.overlay,inputBorder:tokens.colors.inputBorder,success:tokens.colors.success,warning:tokens.colors.warning};
export const screenPadding = tokens.spacing.lg+tokens.spacing.xs;
