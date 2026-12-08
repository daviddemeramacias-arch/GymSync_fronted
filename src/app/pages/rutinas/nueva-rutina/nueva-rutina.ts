import { ChangeDetectorRef, Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgFor, NgIf } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth.service';

@Component({
  selector: 'app-nueva-rutina',
  standalone: true,
  imports: [FormsModule, NgFor, NgIf],
  templateUrl: './nueva-rutina.html',
  styleUrl: './nueva-rutina.scss',
})
export class NuevaRutina {
  msg = '';
  isError = false;
  saving = false;
  difficulties = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];
  routine: any = { name: '', exercise: '', sets_count: 3, reps_count: 12, target_weight_kg: null, difficulty: 'BEGINNER', duration_weeks: 4, gym_id: '' };

  constructor(private api: ApiService, private auth: AuthService, private cdr: ChangeDetectorRef) {
    this.routine.gym_id = this.auth.user()?.gym_id || '';
  }

  async create() {
    this.saving = true;
    try {
      await firstValueFrom(this.api.createRoutine(this.routine));
      this.msg = 'Rutina creada.';
      this.isError = false;
      this.routine = { ...this.routine, name: '', exercise: '', sets_count: 3, reps_count: 12, target_weight_kg: null };
    } catch (e: any) {
      this.msg = errorMessage(e);
      this.isError = true;
    } finally {
      this.saving = false;
      this.cdr.detectChanges();
    }
  }

  difficultyLabel(value: string): string {
    const map: Record<string, string> = { BEGINNER: 'Principiante', INTERMEDIATE: 'Intermedio', ADVANCED: 'Avanzado' };
    return map[value] || value;
  }
}
