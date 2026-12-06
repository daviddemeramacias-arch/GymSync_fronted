import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgIf, NgFor } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { ApiService, errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-socios',
  standalone: true,
  imports: [FormsModule, NgIf, NgFor],
  templateUrl: './socios.html',
  styleUrl: './socios.scss',
})
export class Socios implements OnInit {
  msg = '';
  isError = false;
  plans: any[] = [];
  gyms: any[] = [];
  nextGymId = '';

  user: any = { first_name: '', last_name: '', phone: '', email: '', gym_id: '' };
  mem: any = { user_id: '', plan_id: '', gym_id: '' };

  constructor(private api: ApiService, private auth: AuthService, private cdr: ChangeDetectorRef) {
    const gymId = this.auth.user()?.gym_id || '';
    this.user.gym_id = gymId;
    this.mem.gym_id = gymId;
  }

  async ngOnInit() {
    await this.loadGymSequence();
    await this.loadPlans();
  }

  private setMsg(msg: string, isError = false) {
    this.msg = msg;
    this.isError = isError;
  }

  async loadGymSequence() {
    try {
      const data = await firstValueFrom(this.api.gyms());
      this.gyms = data.gyms || [];
      this.nextGymId = data.next_id || '001';
      this.user.gym_id = this.nextGymId;
      this.syncGym(this.nextGymId);
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.cdr.detectChanges();
    }
  }

  syncGym(value: string) {
    this.mem.gym_id = value;
  }

  useNextGymId() {
    this.user.gym_id = this.nextGymId;
    this.syncGym(this.nextGymId);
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

  async createUser() {
    try {
      const data = await firstValueFrom(this.api.createUser(this.user));
      this.mem.user_id = data.user?.id || '';
      this.setMsg(`Socio creado: ${data.user?.id || ''} - PIN inicial: ${data.pin || ''}`);
      this.user = { first_name: '', last_name: '', phone: '', email: '', gym_id: this.user.gym_id };
      await this.loadGymSequence();
      await this.loadPlans();
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.cdr.detectChanges();
    }
  }

  async assign() {
    try {
      const data = await firstValueFrom(this.api.assignMembership(this.mem));
      this.setMsg('Membresia creada: ' + (data.membership?.id || ''));
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.cdr.detectChanges();
    }
  }
}
