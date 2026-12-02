import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgIf } from '@angular/common';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { errorMessage } from '../../core/api.service';
import { Icon } from '../../shared/icon';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, NgIf, Icon],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login {
  constructor(private auth: AuthService, private router: Router) {}

  phone = '';
  pin = '';
  msg = '';
  loading = false;
  showPin = false;
  year = new Date().getFullYear();

  togglePin() {
    this.showPin = !this.showPin;
  }

  async login() {
    if (this.loading) return;

    if (!this.phone.trim() || !/^\d{4}$/.test(this.pin)) {
      this.msg = 'Ingresa tu teléfono y un PIN de 4 dígitos.';
      return;
    }

    this.loading = true;
    this.msg = '';
    try {
      const data = await firstValueFrom(this.auth.login(this.phone, this.pin));
      this.auth.setSession(data.token, data.user);
      this.router.navigate(['/dashboard']);
    } catch (e: any) {
      this.msg = errorMessage(e);
    } finally {
      this.loading = false;
    }
  }

  /** Entrada de demostración para revisar la interfaz sin backend levantado. */
  demo() {
    this.auth.setSession('demo-session', {
      id: 'demo-owner',
      first_name: 'Carlos',
      last_name: 'Mendoza',
      role_id: 1,
      gym_id: '001',
    });
    this.router.navigate(['/dashboard']);
  }
}
