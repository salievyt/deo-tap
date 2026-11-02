export const FEATURES: {pages:string;menus:string;stores:string;publishing:string;public_access:string;uploads:string;analytics:string;team:string;tags:string;qr:string};
export const LIMITS: {organizations:string;pages:string;menus:string;stores:string;tags:string};
export type FeatureKey = keyof typeof FEATURES;
export type LimitKey = keyof typeof LIMITS;
export const DEFAULT_FEATURES:Record<FeatureKey,boolean>;
export const DEFAULT_LIMITS:Record<LimitKey,number>;
