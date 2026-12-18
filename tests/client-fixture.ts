import type { Dashboard, Inventory, Receipt, Allocation, Expense, SaleDetail } from '../src/shared/contracts.ts';

export const sampleDashboard: Dashboard = {
  dataMode: 'example',
  closedThrough: null,
  "bounds": {
    "first": "2026-12-01",
    "last": "2026-12-07"
  },
  "expenseCategories": [
    {
      "category": "advertising",
      "amount": 33000
    },
    {
      "category": "commission",
      "amount": 69000
    },
    {
      "category": "logistics",
      "amount": 27000
    }
  ],
  "totals": {
    "revenue": 690000,
    "cogs": 400000,
    "expenses": 129000,
    "quantity": 5,
    "profit": 161000,
    "margin": 23.333333333333332
  },
  "byProduct": [
    {
      "id": 1,
      "sku": "A",
      "name": "Товар А",
      ozonId: 'OZ-A', wildberriesId: 'WB-A',
      "revenue": 450000,
      "cogs": 280000,
      "expenses": 85000,
      "quantity": 3,
      "profit": 85000,
      "margin": 18.88888888888889
    },
    {
      "id": 2,
      "sku": "B",
      "name": "Товар Б",
      ozonId: 'OZ-B', wildberriesId: 'WB-B',
      "revenue": 240000,
      "cogs": 120000,
      "expenses": 44000,
      "quantity": 2,
      "profit": 76000,
      "margin": 31.666666666666664
    }
  ],
  "byMarketplace": [
    {
      "name": "Ozon",
      "revenue": 540000,
      "cogs": 300000,
      "expenses": 99000,
      "quantity": 4,
      "profit": 141000,
      "margin": 26.111111111111114
    },
    {
      "name": "Wildberries",
      "revenue": 150000,
      "cogs": 100000,
      "expenses": 30000,
      "quantity": 1,
      "profit": 20000,
      "margin": 13.333333333333334
    }
  ],
  "recentSales": [
    {
      "id": 3,
      "date": "2026-12-07",
      "product_id": 2,
      "product": "Товар Б",
      "marketplace": "Ozon",
      "quantity": 2,
      "unit_price": 120000,
      "revenue": 240000,
      "cogs": 120000,
      "expenses": 44000
    },
    {
      "id": 2,
      "date": "2026-12-06",
      "product_id": 1,
      "product": "Товар А",
      "marketplace": "Wildberries",
      "quantity": 1,
      "unit_price": 150000,
      "revenue": 150000,
      "cogs": 100000,
      "expenses": 30000
    },
    {
      "id": 1,
      "date": "2026-12-05",
      "product_id": 1,
      "product": "Товар А",
      "marketplace": "Ozon",
      "quantity": 2,
      "unit_price": 150000,
      "revenue": 300000,
      "cogs": 180000,
      "expenses": 55000
    }
  ],
  "stockValue": 280000
};
export const sampleReceipts: Receipt[] = [
  {
    "id": 3,
    "product_id": 2,
    "date": "2026-12-04",
    "quantity": 5,
    "unit_cost": 60000,
    "product": "Товар Б"
  },
  {
    "id": 2,
    "product_id": 1,
    "date": "2026-12-03",
    "quantity": 3,
    "unit_cost": 100000,
    "product": "Товар А"
  },
  {
    "id": 1,
    "product_id": 1,
    "date": "2026-12-01",
    "quantity": 1,
    "unit_cost": 80000,
    "product": "Товар А"
  }
];
export const sampleInventory: Inventory = {
  "stock": [
    {
      "id": 1,
      "product": "Товар А",
      "quantity": 1,
      "value": 100000
    },
    {
      "id": 2,
      "product": "Товар Б",
      "quantity": 3,
      "value": 180000
    }
  ],
  "lots": [
    {
      "id": 2,
      "product": "Товар А",
      "date": "2026-12-03",
      "unit_cost": 100000,
      "quantity": 1,
      "value": 100000
    },
    {
      "id": 3,
      "product": "Товар Б",
      "date": "2026-12-04",
      "unit_cost": 60000,
      "quantity": 3,
      "value": 180000
    }
  ],
  "total": 2
};
export const sampleAllocations: Allocation[] = [
  {
    "sale_id": 1,
    "receipt_id": 1,
    "date": "2026-12-01",
    "quantity": 1,
    "unit_cost": 80000,
    "amount": 80000
  },
  {
    "sale_id": 1,
    "receipt_id": 2,
    "date": "2026-12-03",
    "quantity": 1,
    "unit_cost": 100000,
    "amount": 100000
  },
  {
    "sale_id": 2,
    "receipt_id": 2,
    "date": "2026-12-03",
    "quantity": 1,
    "unit_cost": 100000,
    "amount": 100000
  },
  {
    "sale_id": 3,
    "receipt_id": 3,
    "date": "2026-12-04",
    "quantity": 2,
    "unit_cost": 60000,
    "amount": 120000
  }
];
export const sampleExpenses: Expense[] = [
  {
    "sale_id": 1,
    "category": "commission",
    "amount": 30000
  },
  {
    "sale_id": 1,
    "category": "logistics",
    "amount": 10000
  },
  {
    "sale_id": 1,
    "category": "advertising",
    "amount": 15000
  },
  {
    "sale_id": 2,
    "category": "commission",
    "amount": 15000
  },
  {
    "sale_id": 2,
    "category": "logistics",
    "amount": 5000
  },
  {
    "sale_id": 2,
    "category": "advertising",
    "amount": 10000
  },
  {
    "sale_id": 3,
    "category": "commission",
    "amount": 24000
  },
  {
    "sale_id": 3,
    "category": "logistics",
    "amount": 12000
  },
  {
    "sale_id": 3,
    "category": "advertising",
    "amount": 8000
  }
];
export function sampleDetail(id: number): SaleDetail { return { sale: sampleDashboard.recentSales.find(s => s.id === id)!, returnedQuantity: 0, allocations: sampleAllocations.filter(a => a.sale_id === id), expenses: sampleExpenses.filter(e => e.sale_id === id), revisions: [] }; }
