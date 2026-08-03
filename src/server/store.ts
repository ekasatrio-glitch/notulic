import fs from 'node:fs';
import path from 'node:path';

export interface OrderRecord {
  orderId: string;
  reference?: string;
  customerName: string;
  email: string;
  phoneNumber: string;
  packageName: string;
  amount: number;
  quotaTotal: number;
  quotaUsed: number;
  status: 'PENDING_PAYMENT' | 'PAID' | 'FAILED' | 'EXPIRED';
  paymentUrl?: string;
  paymentMethod?: string;
  createdAt: string;
  paidAt?: string;
  workspacePath: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');

function ensureStoreDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(ORDERS_FILE)) {
    fs.writeFileSync(ORDERS_FILE, JSON.stringify({}, null, 2), 'utf-8');
  }
}

export class OrderStore {
  private static loadOrders(): Record<string, OrderRecord> {
    ensureStoreDir();
    try {
      const content = fs.readFileSync(ORDERS_FILE, 'utf-8');
      return JSON.parse(content || '{}');
    } catch {
      return {};
    }
  }

  private static saveOrders(orders: Record<string, OrderRecord>) {
    ensureStoreDir();
    fs.writeFileSync(ORDERS_FILE, JSON.stringify(orders, null, 2), 'utf-8');
  }

  public static save(order: OrderRecord): void {
    const orders = this.loadOrders();
    orders[order.orderId] = order;
    this.saveOrders(orders);
  }

  public static get(orderId: string): OrderRecord | undefined {
    const orders = this.loadOrders();
    return orders[orderId];
  }

  public static updateStatus(orderId: string, status: OrderRecord['status'], extra?: Partial<OrderRecord>): OrderRecord | undefined {
    const orders = this.loadOrders();
    const order = orders[orderId];
    if (order) {
      order.status = status;
      if (status === 'PAID' && !order.paidAt) {
        order.paidAt = new Date().toISOString();
      }
      if (extra) {
        Object.assign(order, extra);
      }
      orders[orderId] = order;
      this.saveOrders(orders);
    }
    return order;
  }

  public static getAll(): OrderRecord[] {
    const orders = this.loadOrders();
    return Object.values(orders);
  }
}
