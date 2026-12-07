import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgIf, NgFor, NgClass } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth.service';

@Component({
  selector: 'app-todos-socios',
  standalone: true,
  imports: [FormsModule, NgIf, NgFor, NgClass],
  templateUrl: './todos-socios.html',
  styleUrl: './todos-socios.scss',
})
export class TodosSocios implements OnInit {
  msg = '';
  isError = false;
  loading = false;
  plans: any[] = [];
  socios: any[] = [];

  /** Fila que se esta editando y su copia editable. */
  editingId = '';
  edit: any = { first_name: '', last_name: '', phone: '', email: '', plan_id: '' };

  /** Extender vencimiento de membresia. */
  extendingId = '';
  extendDays = 15;

  constructor(private api: ApiService, private auth: AuthService, private cdr: ChangeDetectorRef) {}

  async ngOnInit() {
    await this.loadPlans();
    await this.loadSocios();
  }

  private setMsg(msg: string, isError = false) {
    this.msg = msg;
    this.isError = isError;
  }

  async loadPlans() {
    try {
      const data = await firstValueFrom(this.api.plans());
      this.plans = data.plans || [];
    } catch {
      this.plans = [];
    } finally {
      this.cdr.detectChanges();
    }
  }

  async loadSocios(showMsg = true) {
    this.loading = true;
    try {
      const data = await firstValueFrom(this.api.socios());
      this.socios = data.socios || [];
      if (showMsg) this.setMsg(`${this.socios.length} socios cargados`);
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  openEdit(s: any) {
    this.editingId = s.id;
    this.edit = {
      first_name: s.first_name,
      last_name: s.last_name,
      phone: s.phone,
      email: s.email || '',
      plan_id: s.plan_id || '',
    };
  }

  closeEdit() {
    this.editingId = '';
  }

  openExtend(s: any) {
    this.extendingId = s.id;
    this.extendDays = 15;
  }

  closeExtend() {
    this.extendingId = '';
  }

  async saveExtend(s: any) {
    if (!s.membership_id) {
      this.setMsg('Este socio no tiene una membresia activa para extender.', true);
      return;
    }
    const days = Number(this.extendDays);
    if (!Number.isFinite(days) || days < 1) {
      this.setMsg('Ingresa un numero de dias valido (1 o mas).', true);
      return;
    }
    try {
      const data = await firstValueFrom(this.api.extendMembership(s.membership_id, days));
      this.setMsg(data.message || `Membresia extendida ${days} dias`);
      this.closeExtend();
      await this.loadSocios(false);
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.cdr.detectChanges();
    }
  }

  daysLeft(s: any): string {
    if (!s.end_date) return 'Sin membresia';
    const end = new Date(s.end_date);
    if (isNaN(end.getTime())) return '-';
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const endDay = new Date(end);
    endDay.setHours(0, 0, 0, 0);
    const diff = Math.round((endDay.getTime() - today.getTime()) / 86400000);
    if (diff < 0) return `Vencida hace ${Math.abs(diff)} dia(s)`;
    if (diff === 0) return 'Vence hoy';
    return `${diff} dia(s) restante(s)`;
  }

  async saveEdit(s: any) {
    try {
      await firstValueFrom(this.api.updateUser(s.id, {
        first_name: this.edit.first_name,
        last_name: this.edit.last_name,
        phone: this.edit.phone,
        email: this.edit.email || null,
      }));
      if (this.edit.plan_id && this.edit.plan_id !== s.plan_id && s.membership_id) {
        await firstValueFrom(this.api.updateMembershipPlan(s.membership_id, this.edit.plan_id));
      }
      this.setMsg('Socio actualizado correctamente');
      this.closeEdit();
      await this.loadSocios(false);
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.cdr.detectChanges();
    }
  }

  async deactivate(s: any) {
    if (!confirm(`Dar de baja a ${s.first_name} ${s.last_name}? Se cancelara su membresia activa.`)) return;
    try {
      await firstValueFrom(this.api.deactivateUser(s.id));
      this.setMsg('Socio dado de baja');
      await this.loadSocios(false);
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.cdr.detectChanges();
    }
  }

  async deleteSocio(s: any) {
    const name = `${s.first_name || ''} ${s.last_name || ''}`.trim() || 'este socio';
    if (!confirm(`Eliminar por completo a ${name}? Esta accion borrara su cuenta y su historial relacionado. No se puede deshacer.`)) return;
    try {
      await firstValueFrom(this.api.deleteUser(s.id));
      this.setMsg(`Socio eliminado: ${name}`);
      if (this.editingId === s.id) this.closeEdit();
      await this.loadSocios(false);
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.cdr.detectChanges();
    }
  }

  async regeneratePin(s: any) {
    try {
      const data = await firstValueFrom(this.api.generatePin(s.id));
      this.setMsg(`Nuevo PIN para ${s.first_name} ${s.last_name}: ${data.pin} (entregalo por WhatsApp)`);
      await this.loadSocios(false);
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.cdr.detectChanges();
    }
  }

  pinLabel(s: any): string {
    return s.has_pin ? '****' : 'Sin PIN';
  }

  statusClass(status: string): string {
    return status === 'ACTIVE' ? 'ok' : status === 'INACTIVE' ? 'bad' : 'warn';
  }

  statusLabel(status: string): string {
    const map: Record<string, string> = {
      ACTIVE: 'Activo', INACTIVE: 'Baja', OVERDUE: 'Moroso', FROZEN: 'Congelado', CANCELLED: 'Cancelado',
    };
    return map[status] || status;
  }

  formatDate(value: any): string {
    if (!value) return '-';
    const d = new Date(value);
    return isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('es-EC');
  }
}
