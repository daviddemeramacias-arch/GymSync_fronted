import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgIf, NgFor } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth.service';

@Component({
  selector: 'app-cuentas-bancarias',
  standalone: true,
  imports: [FormsModule, NgIf, NgFor],
  templateUrl: './cuentas.html',
  styleUrl: './cuentas.scss',
})
export class CuentasBancarias implements OnInit {
  accounts: any[] = [];
  msg = '';
  isError = false;
  loading = false;
  saving = false;
  editingId: string | null = null;

  form: any = {
    gym_id: '',
    bank_name: '',
    account_type: 'SAVINGS',
    account_number: '',
    account_holder: '',
    id_number: '',
    is_active: true,
  };

  constructor(private api: ApiService, private auth: AuthService, private cdr: ChangeDetectorRef) {
    this.form.gym_id = this.auth.user()?.gym_id || '';
  }

  ngOnInit() { this.load(); }

  emptyForm() {
    return {
      gym_id: this.auth.user()?.gym_id || '',
      bank_name: '',
      account_type: 'SAVINGS',
      account_number: '',
      account_holder: '',
      id_number: '',
      is_active: true,
    };
  }

  async load() {
    this.loading = true;
    try {
      const data = await firstValueFrom(this.api.bankAccounts(this.auth.user()?.gym_id || ''));
      this.accounts = data.bank_accounts || [];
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

  newAccount() {
    this.editingId = null;
    this.form = this.emptyForm();
    this.msg = '';
    this.isError = false;
    this.cdr.detectChanges();
  }

  edit(a: any) {
    this.editingId = a.id;
    this.form = {
      gym_id: a.gym_id || this.auth.user()?.gym_id || '',
      bank_name: a.bank_name || '',
      account_type: a.account_type || 'SAVINGS',
      account_number: a.account_number || '',
      account_holder: a.account_holder || '',
      id_number: a.id_number || '',
      is_active: !!a.is_active,
    };
    this.msg = '';
    this.isError = false;
    this.cdr.detectChanges();
  }

  async save() {
    if (!this.form.bank_name || !this.form.account_number || !this.form.account_holder) {
      this.msg = 'Completa banco, número de cuenta y titular.';
      this.isError = true;
      return;
    }
    this.saving = true;
    try {
      if (this.editingId) {
        await firstValueFrom(this.api.updateBankAccount(this.editingId, this.form));
        this.msg = 'Cuenta actualizada.';
      } else {
        await firstValueFrom(this.api.createBankAccount(this.form));
        this.msg = 'Cuenta creada.';
      }
      this.isError = false;
      this.editingId = null;
      this.form = this.emptyForm();
      await this.load();
    } catch (e: any) {
      this.msg = errorMessage(e);
      this.isError = true;
    } finally {
      this.saving = false;
      this.cdr.detectChanges();
    }
  }

  async remove(a: any) {
    const ok = confirm(`Eliminar la cuenta ${a.bank_name} (${a.account_number})?`);
    if (!ok) return;
    try {
      await firstValueFrom(this.api.deleteBankAccount(a.id));
      if (this.editingId === a.id) this.newAccount();
      this.msg = 'Cuenta eliminada.';
      this.isError = false;
      await this.load();
    } catch (e: any) {
      this.msg = errorMessage(e);
      this.isError = true;
    } finally {
      this.cdr.detectChanges();
    }
  }

  typeLabel(t: string): string {
    return t === 'CHECKING' ? 'Corriente' : 'Ahorros';
  }
}
