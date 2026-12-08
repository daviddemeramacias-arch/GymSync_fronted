import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgIf, NgFor } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth.service';

@Component({
  selector: 'app-lista-rutinas',
  standalone: true,
  imports: [FormsModule, NgIf, NgFor],
  templateUrl: './lista-rutinas.html',
  styleUrl: './lista-rutinas.scss',
})
export class ListaRutinas implements OnInit {
  routines: any[] = [];
  msg = '';
  isError = false;
  loading = false;
  difficulties = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];
  editing: any = null;
  saving = false;

  constructor(private api: ApiService, private auth: AuthService, private cdr: ChangeDetectorRef) {}

  ngOnInit() { this.load(); }

  async load() {
    this.loading = true;
    try {
      const data = await firstValueFrom(this.api.routines(this.auth.user()?.gym_id || ''));
      this.routines = data.routines || [];
      this.msg = ''; this.isError = false;
    } catch (e: any) {
      this.msg = errorMessage(e); this.isError = true;
    } finally {
      this.loading = false; this.cdr.detectChanges();
    }
  }

  openEdit(r: any) {
    this.editing = {
      id: r.id,
      name: r.name || '',
      exercise: r.exercise || '',
      sets_count: r.sets_count ?? r.sets ?? 3,
      reps_count: r.reps_count ?? r.reps ?? 12,
      target_weight_kg: r.target_weight_kg ?? null,
      difficulty: r.difficulty || 'BEGINNER',
      duration_weeks: r.duration_weeks ?? 4,
      gym_id: r.gym_id || this.auth.user()?.gym_id || '',
    };
    this.msg = ''; this.isError = false;
    this.cdr.detectChanges();
  }
  closeEdit() { this.editing = null; this.cdr.detectChanges(); }

  async saveEdit() {
    if (!this.editing) return;
    this.saving = true;
    try {
      const { id, ...body } = this.editing;
      await firstValueFrom(this.api.updateRoutine(id, body));
      this.msg = 'Rutina actualizada.'; this.isError = false;
      this.closeEdit();
      await this.load();
    } catch (e: any) {
      this.msg = errorMessage(e); this.isError = true;
    } finally {
      this.saving = false; this.cdr.detectChanges();
    }
  }

  async remove(r: any) {
    const ok = confirm(`Eliminar la rutina "${r.name}"?`);
    if (!ok) return;
    try {
      await firstValueFrom(this.api.deleteRoutine(r.id));
      this.msg = 'Rutina eliminada.'; this.isError = false;
      await this.load();
    } catch (e: any) {
      this.msg = errorMessage(e); this.isError = true;
    } finally {
      this.cdr.detectChanges();
    }
  }

  difficultyLabel(value: string): string {
    const map: Record<string, string> = { BEGINNER: 'Principiante', INTERMEDIATE: 'Intermedio', ADVANCED: 'Avanzado' };
    return map[value] || value;
  }
}
