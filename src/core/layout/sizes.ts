/** Sizes shared by layout, line routing, drawing and tests. */

/** Box sizes, shared with the node styles. */
export const BOX = { w: 220, h: 88, bigW: 300, bigH: 100 };
/** Size of an always-visible line label; its text wraps to this width. */
export const LABEL = { w: 170, line: 16, charW: 6.6, pad: 10 };
export const labelHeight = (text: string) => Math.ceil((text.length * LABEL.charW) / (LABEL.w - LABEL.pad * 2)) * LABEL.line + LABEL.pad;

/** The space a box takes when its top-left corner is at `at`. */
export const rectOf = (at: { x: number; y: number }, big?: boolean) => ({ x: at.x, y: at.y, width: big ? BOX.bigW : BOX.w, height: big ? BOX.bigH : BOX.h });
