import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { NgIf, NgFor } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { ApiService, errorMessage } from '../../core/api.service';

@Component({
  selector: 'app-pagos',
  standalone: true,
  imports: [NgIf, NgFor],
  templateUrl: './pagos.html',
  styleUrl: './pagos.scss',
})
export class Pagos implements OnInit {
  payments: any[] = [];
  msg = '';
  isError = false;
  loading = false;
  gymId = '';
  selected: any = null;

  constructor(private api: ApiService, private cdr: ChangeDetectorRef) {}

  ngOnInit() { this.load(); }

  async load() {
    this.loading = true;
    try {
      const data = await firstValueFrom(this.api.pendingPayments(this.gymId));
      this.payments = data.payments || [];
      this.msg = '';
      this.isError = false;
    } catch (e: any) {
      this.msg = errorMessage(e);
      this.isError = true;
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  async approve(p: any) {
    try {
      await firstValueFrom(this.api.approvePayment(p.id));
      if (this.selected?.id === p.id) this.selected = null;
      this.msg = 'Pago aprobado.';
      this.isError = false;
      await this.load();
    } catch (e: any) {
      this.msg = errorMessage(e);
      this.isError = true;
    } finally {
      this.cdr.detectChanges();
    }
  }

  async reject(p: any) {
    const reason = prompt('Motivo del rechazo (opcional):', 'Comprobante no válido') || 'Rechazado por admin';
    try {
      await firstValueFrom(this.api.rejectPayment(p.id, reason));
      if (this.selected?.id === p.id) this.selected = null;
      this.msg = 'Pago rechazado.';
      this.isError = false;
      await this.load();
    } catch (e: any) {
      this.msg = errorMessage(e);
      this.isError = true;
    } finally {
      this.cdr.detectChanges();
    }
  }

  openReceipt(p: any) { this.selected = p; this.cdr.detectChanges(); }
  closeReceipt() { this.selected = null; this.cdr.detectChanges(); }

  money(value: any): string {
    return Number(value || 0).toLocaleString('es-EC', { style: 'currency', currency: 'USD' });
  }
  short(value: any): string { return value ? String(value).slice(0, 8) : '-'; }
  methodLabel(method: string): string {
    const map: Record<string, string> = { CASH: 'Efectivo', TRANSFER: 'Transferencia', CARD: 'Tarjeta' };
    return map[method] || method || '-';
  }
  personName(p: any): string {
    const name = `${p.first_name || ''} ${p.last_name || ''}`.trim();
    return name || this.short(p.user_id);
  }
  concept(p: any): string {
    if (p.plan_name) return p.plan_name;
    const notes = String(p.notes || '').toLowerCase();
    if (notes.includes('acceso diario')) return 'Acceso diario';
    return 'Pago';
  }
  fmtDate(value: any): string {
    if (!value) return '-';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '-';
    return d.toLocaleDateString('es-EC', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
}
