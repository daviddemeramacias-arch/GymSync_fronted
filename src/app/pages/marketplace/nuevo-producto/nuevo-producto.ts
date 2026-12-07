import { ChangeDetectorRef, Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgIf, NgFor } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth.service';

@Component({
  selector: 'app-nuevo-producto',
  standalone: true,
  imports: [FormsModule, NgIf, NgFor],
  templateUrl: './nuevo-producto.html',
  styleUrl: './nuevo-producto.scss',
})
export class NuevoProducto {
  msg = '';
  isError = false;
  categories = ['SUPPLEMENT', 'CLOTHING', 'ACCESSORY', 'OTHER'];
  prod: any = { name: '', category: 'SUPPLEMENT', price: 0, stock: 0, gym_id: '', image_url: '' };
  imagePreview = '';
  imageName = '';

  constructor(private api: ApiService, private auth: AuthService, private cdr: ChangeDetectorRef) {
    this.prod.gym_id = this.auth.user()?.gym_id || '';
  }

  private setMsg(msg: string, isError = false) {
    this.msg = msg;
    this.isError = isError;
  }

  async onImageSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      this.setMsg('Selecciona un archivo de imagen válido.', true);
      input.value = '';
      this.cdr.detectChanges();
      return;
    }
    this.imageName = file.name;
    try {
      const dataUrl = await this.fitToPortrait(file, 1080, 1350);
      this.prod.image_url = dataUrl;
      this.imagePreview = dataUrl;
      this.setMsg('Imagen ajustada a 4:5 (1080 x 1350 px).');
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
          const targetRatio = targetW / targetH; // 4:5 = 0.8
          const srcRatio = img.width / img.height;
          let sx = 0, sy = 0, sw = img.width, sh = img.height;
          if (srcRatio > targetRatio) {
            // source is wider -> crop sides
            sh = img.height;
            sw = Math.round(sh * targetRatio);
            sx = Math.round((img.width - sw) / 2);
          } else {
            // source is taller/narrower -> crop top/bottom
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

  removeImage() {
    this.prod.image_url = '';
    this.imagePreview = '';
    this.imageName = '';
    this.cdr.detectChanges();
  }

  async create() {
    try {
      const data = await firstValueFrom(this.api.createProduct(this.prod));
      this.setMsg('Producto creado: ' + (data.product?.name || data.product?.id || ''));
      this.prod = { ...this.prod, name: '', price: 0, stock: 0, image_url: '' };
      this.imagePreview = '';
      this.imageName = '';
    } catch (e: any) {
      this.setMsg(errorMessage(e), true);
    } finally {
      this.cdr.detectChanges();
    }
  }

  categoryLabel(category: string): string {
    const map: Record<string, string> = {
      SUPPLEMENT: 'Suplemento', CLOTHING: 'Ropa', ACCESSORY: 'Accesorio', OTHER: 'Otro',
    };
    return map[category] || category;
  }
}
