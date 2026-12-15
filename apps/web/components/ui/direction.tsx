"use client"

import { Direction } from "radix-ui"

/** Radix ignores the page's `dir`, so arrow keys and menus need it passed in. */
export const DirectionProvider = Direction.Provider
