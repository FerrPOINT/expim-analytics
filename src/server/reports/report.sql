-- One row per sale. Child totals are independent to avoid multiplying amounts.
SELECT s.id, s.date, s.product_id, p.name AS product, s.marketplace,
       s.quantity, s.unit_price, s.quantity * s.unit_price AS revenue,
       COALESCE((
         SELECT SUM(a.quantity * r.unit_cost)
         FROM allocations a JOIN receipts r ON r.id = a.receipt_id
         WHERE a.sale_id = s.id
       ), 0) AS cogs,
       COALESCE((
         SELECT SUM(e.amount) FROM expenses e WHERE e.sale_id = s.id
       ), 0) AS expenses
FROM sales s JOIN products p ON p.id = s.product_id
WHERE s.date BETWEEN ? AND ?
