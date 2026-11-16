import type { Article } from "../types";
import { start } from "./start";
import { setup } from "./setup";
import { staff } from "./staff";
import { waiter } from "./waiter";
import { billNotify } from "./bill-notify";
import { owner } from "./owner";
import { other } from "./other";
import { help } from "./help";

/** Reading order: also used for previous/next navigation. */
export const articles: Article[] = [...start, ...setup, ...staff, ...waiter, ...billNotify, ...owner, ...other, ...help];
export const bySlug = new Map(articles.map((a) => [a.slug, a]));
