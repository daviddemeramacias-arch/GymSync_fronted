import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgIf, NgFor } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth.service';

@Component({
  selector: 'app-catalogo',
  standalone: true,
  imports: [FormsModule, NgIf, NgFor],
  templateUrl: './catalogo.html',
  styleUrl: './catalogo.scss',
})
export class Catalogo implements OnInit {
  products: any[] = [];
  msg = '';
  isError = false;
  loading = false;
  categories = ['SUPPLEMENT', 'CLOTHING', 'ACCESSORY', 'OTHER'];

  // edit modal
  editing: any = null;
  editPreview = '';
  editImageName = '';
  savingEdit = false;

  constructor(private api: ApiService, private auth: AuthService, private cdr: ChangeDetectorRef) {}

  ngOnInit() {
    this.load();
  }

  private setMsg(msg: string, isError = false) {
    this.msg = msg;
    this.isError = isError;
  }

  async load() {
    this.loading = true;
    try {
      const data = await firstValueFrom(this.api.products(this.auth.user()?.gym_id || ''));
      this.products = data.products || [];
      this.msg = '';
      this.isError = false;
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  openEdit(p: any) {
    this.editing = {
      id: p.id,
      name: p.name || '',
      category: p.category || 'SUPPLEMENT',
      price: Number(p.price || 0),
      stock: Number(p.stock || 0),
      gym_id: p.gym_id || this.auth.user()?.gym_id || '',
      image_url: p.image_url || '',
    };
    this.editPreview = p.image_url || '';
    this.editImageName = '';
    this.msg = '';
    this.cdr.detectChanges();
  }

  closeEdit() {
    this.editing = null;
    this.editPreview = '';
    this.editImageName = '';
    this.cdr.detectChanges();
  }

  async onEditImageSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !this.editing) return;
    if (!file.type.startsWith('image/')) {
      this.setMsg('Selecciona un archivo de imagen válido.', true);
      input.value = '';
      this.cdr.detectChanges();
      return;
    }
    this.editImageName = file.name;
    try {
      const dataUrl = await this.fitToPortrait(file, 1080, 1350);
      this.editing.image_url = dataUrl;
      this.editPreview = dataUrl;
    } catch {
      this.setMsg('No se pudo procesar la imagen.', true);
    } finally {
      input.value = '';
      this.cdr.detectChanges();
    }
  }

  private fitToPortrait(file: File, targetW: number, targetH: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('read'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('img'));
        img.onload = () => {
          const targetRatio = targetW / targetH;
          const srcRatio = img.width / img.height;
          let sx = 0, sy = 0, sw = img.width, sh = img.height;
          if (srcRatio > targetRatio) {
            sh = img.height;
            sw = Math.round(sh * targetRatio);
            sx = Math.round((img.width - sw) / 2);
          } else {
            sw = img.width;
            sh = Math.round(sw / targetRatio);
            sy = Math.round((img.height - sh) / 2);
          }
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject(new Error('ctx'));
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
          resolve(canvas.toDataURL('image/jpeg', 0.86));
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  removeEditImage() {
    if (!this.editing) return;
    this.editing.image_url = '';
    this.editPreview = '';
    this.editImageName = '';
    this.cdr.detectChanges();
  }

  async saveEdit() {
    if (!this.editing) return;
    this.savingEdit = true;
    try {
      const { id, ...body } = this.editing;
      await firstValueFrom(this.api.updateProduct(id, body));
      this.setMsg('Producto actualizado: ' + (this.editing.name || ''));
      this.closeEdit();
      await this.load();
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.savingEdit = false;
      this.cdr.detectChanges();
    }
  }

  async remove(p: any) {
    const ok = confirm(`Eliminar "${p.name}" por completo? Esta acción no se puede deshacer.`);
    if (!ok) return;
    try {
      await firstValueFrom(this.api.deleteProduct(p.id));
      this.setMsg('Producto eliminado: ' + (p.name || ''));
      await this.load();
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.cdr.detectChanges();
    }
  }

  money(value: any): string {
    return Number(value || 0).toLocaleString('es-EC', { style: 'currency', currency: 'USD' });
  }

  categoryLabel(category: string): string {
    const map: Record<string, string> = {
      SUPPLEMENT: 'Suplemento', CLOTHING: 'Ropa', ACCESSORY: 'Accesorio', OTHER: 'Otro',
    };
    return map[category] || category;
  }
}
