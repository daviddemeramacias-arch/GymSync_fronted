import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgIf, NgFor, NgClass } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth.service';

@Component({
  selector: 'app-registrar-pedido',
  standalone: true,
  imports: [FormsModule, NgIf, NgFor, NgClass],
  templateUrl: './registrar-pedido.html',
  styleUrl: './registrar-pedido.scss',
})
export class RegistrarPedido implements OnInit {
  products: any[] = [];
  socios: any[] = [];
  orders: any[] = [];
  loadingOrders = false;
  msg = '';
  isError = false;
  order: any = { product_id: '', user_id: '', gym_id: '', quantity: 1 };

  constructor(private api: ApiService, private auth: AuthService, private cdr: ChangeDetectorRef) {
    this.order.gym_id = this.auth.user()?.gym_id || '';
  }

  ngOnInit() {
    this.loadProducts();
    this.loadSocios();
    this.loadOrders();
  }

  private setMsg(msg: string, isError = false) {
    this.msg = msg;
    this.isError = isError;
  }

  async loadProducts() {
    try {
      const data = await firstValueFrom(this.api.products(this.order.gym_id));
      this.products = data.products || [];
    } catch {
      this.products = [];
    } finally {
      this.cdr.detectChanges();
    }
  }

  async loadSocios() {
    try {
      const data = await firstValueFrom(this.api.socios());
      this.socios = data.socios || [];
    } catch {
      this.socios = [];
    } finally {
      this.cdr.detectChanges();
    }
  }

  async loadOrders() {
    this.loadingOrders = true;
    try {
      const data = await firstValueFrom(this.api.orders());
      this.orders = data.orders || [];
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.loadingOrders = false;
      this.cdr.detectChanges();
    }
  }

  async orderProduct() {
    try {
      const data = await firstValueFrom(this.api.createOrder(this.order));
      this.setMsg('Pedido creado. Token pickup: ' + (data.order?.token || ''));
      this.order = { ...this.order, product_id: '', user_id: '', quantity: 1 };
      await this.loadOrders();
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.cdr.detectChanges();
    }
  }

  async setOrderStatus(o: any, status: string) {
    try {
      await firstValueFrom(this.api.updateOrderStatus(o.id, status));
      this.setMsg(status === 'DELIVERED' ? 'Pedido marcado como entregado' : 'Pedido cancelado');
      await this.loadOrders();
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.cdr.detectChanges();
    }
  }

  money(value: any): string {
    return Number(value || 0).toLocaleString('es-EC', { style: 'currency', currency: 'USD' });
  }

  formatDate(value: any): string {
    if (!value) return '-';
    const d = new Date(value);
    return isNaN(d.getTime()) ? String(value) : d.toLocaleString('es-EC', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

  orderStatusClass(status: string): string {
    return status === 'DELIVERED' ? 'ok' : status === 'CANCELLED' ? 'bad' : 'warn';
  }

  orderStatusLabel(status: string): string {
    const map: Record<string, string> = {
      PENDING: 'Pendiente', DELIVERED: 'Entregado', CANCELLED: 'Cancelado',
    };
    return map[status] || status;
  }
}
