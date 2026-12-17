import { Type, type Static } from '@sinclair/typebox';

export const marketplaces = ['Ozon', 'Wildberries'] as const;
export type Marketplace = typeof marketplaces[number];
const id = Type.Integer({ minimum: 1, maximum: 2147483647 });
const amount = Type.Integer({ minimum: 0, maximum: 100000000 });
const date = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const fields = {
  productId: id, date, quantity: Type.Integer({ minimum: 1, maximum: 100000 }), unitAmount: amount
};
export const ReceiptInput = Type.Object(fields, { additionalProperties: false });
export const SaleInput = Type.Object({
  ...fields, marketplace: Type.Union(marketplaces.map(m => Type.Literal(m))),
  commission: amount, logistics: amount, advertising: amount
}, { additionalProperties: false });
export const Period = Type.Object({ from: Type.Optional(date), to: Type.Optional(date) }, { additionalProperties: false });
export type ReceiptInput = Static<typeof ReceiptInput>;
export type SaleInput = Static<typeof SaleInput>;
export type Period = Static<typeof Period>;

export type Totals = { revenue: number; cogs: number; expenses: number; profit: number; margin: number | null; quantity: number };
export type Sale = { id: number; date: string; product_id: number; product: string; marketplace: Marketplace;
  quantity: number; unit_price: number; revenue: number; cogs: number; expenses: number };
export type Receipt = { id: number; product_id: number; date: string; quantity: number; unit_cost: number; product: string };
export type Allocation = { sale_id: number; receipt_id: number; date: string; quantity: number; unit_cost: number; amount: number };
export type Expense = { sale_id: number; category: 'commission' | 'logistics' | 'advertising'; amount: number };
export type Product = { id: number; sku: string; name: string };
export type Stock = { id: number; product: string; quantity: number; value: number };
export type Lot = { id: number; product: string; date: string; quantity: number; unit_cost: number; value: number };
export type Dashboard = {
  totals: Totals; byProduct: (Totals & { id: number; name: string })[];
  byMarketplace: (Totals & { name: Marketplace })[]; sales: Sale[]; receipts: Receipt[];
  stock: Stock[]; lots: Lot[]; products: Product[]; bounds: { first: string | null; last: string | null };
  details: Allocation[]; expenseCategories: { category: Expense['category']; amount: number }[]; saleExpenses: Expense[];
};
