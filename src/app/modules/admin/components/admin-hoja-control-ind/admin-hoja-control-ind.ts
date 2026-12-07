import { Component, OnInit, Inject, PLATFORM_ID, ChangeDetectorRef } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import Swal from 'sweetalert2';

// Servicios
import { GrupoService } from '../../../../core/services/grupo.service';
import { ClienteService } from '../../../../core/services/cliente.service';
import { UppercaseDirective } from '../../uppercase.directive';
import { environment } from '../../../../../environments/environment';

@Component({
  selector: 'app-admin-hoja-control-ind',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, UppercaseDirective],
  templateUrl: './admin-hoja-control-ind.html',
  styleUrl: './admin-hoja-control-ind.css',
})
export class AdminHojaControlInd implements OnInit {
  hojaControlIndForm: FormGroup;

  // Datos para listas y filtros
  asesores: any[] = [];
  todosLosAsesores: any[] = [];
  clientesTotales: any[] = [];
  clientesFiltrados: any[] = [];
  creditosTotales: any[] = [];
  gruposActivos: any[] = [];
  gruposFiltradosPorAsesor: any[] = [];

  // Control de UI
  showClienteSuggestions: boolean = false;
  ultimoCredito: any = null;
  clienteSeleccionado: any = null;

  constructor(
    @Inject(PLATFORM_ID) private platformId: Object,
    private fb: FormBuilder,
    private grupoService: GrupoService,
    private clienteService: ClienteService,
    private cdr: ChangeDetectorRef
  ) {
    this.hojaControlIndForm = this.fb.group({
      idCliente: [''],
      nombreCliente: ['', Validators.required],
      ciclo: [1, [Validators.required, Validators.min(1)]],
      asesor: ['', Validators.required],
      fechaPrimerPago: ['', Validators.required], // El input date necesita YYYY-MM-DD
      montoSolicitado: ['', [Validators.required, Validators.min(0)]],
      tasaInteres: [7, [Validators.required, Validators.min(0)]],
      equivalenciaMeses: [4, [Validators.required, Validators.min(1)]],
      saldoInicial: [0],
      garantia: [0, [Validators.required, Validators.min(0)]],
      porcentajeGarantia: [10, [Validators.required, Validators.min(0)]],
      garantiaPredial: [''],
      tipoPago: ['Semanal', Validators.required],
      noPagos: [16, [Validators.required, Validators.min(1)]],
      diaPago: ['Lunes', Validators.required],
      horaVisita: ['', Validators.required],
      horarioAtencion: [''],
      pagoPactado: [0, [Validators.required, Validators.min(0)]],
      nombreGrupo: [''],
      estadoGrupo: ['CC', Validators.required],
      semanas: [16]
    });
  }

  ngOnInit(): void {
    if (isPlatformBrowser(this.platformId)) {
      this.cargarAsesores();
      this.cargarClientes();
      this.cargarCreditos();
      this.cargarGrupos();
    }
    this.setupSubscriptions();
  }

  setupSubscriptions() {
    const fieldsToWatch = ['montoSolicitado', 'tasaInteres', 'equivalenciaMeses', 'noPagos', 'porcentajeGarantia'];
    fieldsToWatch.forEach(field => {
      this.hojaControlIndForm.get(field)?.valueChanges.subscribe(() => {
        this.calcularPagoYTotal();
      });
    });

    this.hojaControlIndForm.get('asesor')?.valueChanges.subscribe(asesorId => {
      this.filtrarGruposPorAsesor(asesorId);
    });

    this.hojaControlIndForm.get('nombreGrupo')?.valueChanges.subscribe(grupoId => {
      if (grupoId) {
        const grp = this.gruposActivos.find(g => g._id === grupoId);
        if (grp?.estadoGrupo) {
          this.hojaControlIndForm.get('estadoGrupo')?.setValue(grp.estadoGrupo);
        }
      }
    });

    this.hojaControlIndForm.get('fechaPrimerPago')?.valueChanges.subscribe(fecha => {
      if (fecha) {
        const diaDetectado = this.obtenerDiaSemanaDeFecha(fecha);
        if (diaDetectado) {
          this.hojaControlIndForm.get('diaPago')?.setValue(diaDetectado, { emitEvent: false });
        }
      }
    });
  }

  obtenerDiaSemanaDeFecha(fechaStr: string): string {
    if (!fechaStr) return '';
    const partes = String(fechaStr).split('T')[0].split('-');
    if (partes.length !== 3) return '';
    const year = Number(partes[0]);
    const month = Number(partes[1]) - 1;
    const day = Number(partes[2]);
    if (isNaN(year) || isNaN(month) || isNaN(day)) return '';
    const fechaLocal = new Date(year, month, day);
    const dias = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    return dias[fechaLocal.getDay()] || '';
  }

  filtrarGruposPorAsesor(asesorId: string) {
    if (!asesorId) {
      this.gruposFiltradosPorAsesor = [];
      const currentGrupoId = this.hojaControlIndForm.get('nombreGrupo')?.value;
      if (currentGrupoId) {
        this.hojaControlIndForm.get('nombreGrupo')?.setValue('');
      }
      return;
    }

    // Buscar el asesor seleccionado para determinar su coordinación
    const poolAsesores = this.todosLosAsesores.length > 0 ? this.todosLosAsesores : this.asesores;
    const asesorSeleccionado = poolAsesores.find(a => String(a._id) === String(asesorId));

    const aCoord = asesorSeleccionado?.coordinacion;
    const coordinacionId = (aCoord && typeof aCoord === 'object')
      ? String(aCoord._id || aCoord.id || '')
      : String(aCoord || '');

    if (coordinacionId) {
      // Identificar todos los asesores pertenecientes a la misma coordinación
      const asesoresCoordIds = new Set(
        poolAsesores
          .filter(a => {
            const c = a.coordinacion;
            const cId = (c && typeof c === 'object') ? String(c._id || c.id || '') : String(c || '');
            return cId && cId === coordinacionId;
          })
          .map(a => String(a._id))
      );
      asesoresCoordIds.add(String(asesorId));

      // Filtrar grupos por coordinación completa (coordinación directa o vía asesor del grupo)
      this.gruposFiltradosPorAsesor = this.gruposActivos.filter(g => {
        // 1. Coordinación asignada directamente al grupo
        const gCoord = g.coordinacion;
        const gCoordId = (gCoord && typeof gCoord === 'object')
          ? String(gCoord._id || gCoord.id || '')
          : String(gCoord || '');
        if (gCoordId && gCoordId === coordinacionId) {
          return true;
        }

        // 2. Asesor del grupo pertenece a la misma coordinación
        const gAsesorId = typeof g.asesor === 'object' ? String(g.asesor?._id || '') : String(g.asesor || '');
        if (gAsesorId && asesoresCoordIds.has(gAsesorId)) {
          return true;
        }

        const gAsesorCoord = g.asesor?.coordinacion;
        const gAsesorCoordId = (gAsesorCoord && typeof gAsesorCoord === 'object')
          ? String(gAsesorCoord._id || gAsesorCoord.id || '')
          : String(gAsesorCoord || '');
        if (gAsesorCoordId && gAsesorCoordId === coordinacionId) {
          return true;
        }

        return false;
      });
    } else {
      // Fallback si el asesor no tiene coordinación: mostrar los del asesor
      this.gruposFiltradosPorAsesor = this.gruposActivos.filter(g => {
        const gAsesorId = typeof g.asesor === 'object' ? String(g.asesor?._id || '') : String(g.asesor || '');
        return gAsesorId === String(asesorId);
      });
    }

    // Ordenar alfabéticamente
    this.gruposFiltradosPorAsesor.sort((a, b) => (a.nombre || '').localeCompare(b.nombre || ''));

    // Reset nombreGrupo si el grupo seleccionado ya no pertenece a la lista de la coordinación
    const currentGrupoId = this.hojaControlIndForm.get('nombreGrupo')?.value;
    if (currentGrupoId && !this.gruposFiltradosPorAsesor.find(g => String(g._id) === String(currentGrupoId))) {
      this.hojaControlIndForm.get('nombreGrupo')?.setValue('');
    }
  }

  // --- HELPERS PARA OBTENER ÚLTIMO CRÉDITO Y CICLO ---
  getUltimoCreditoCliente(cliente: any): any {
    if (!cliente || !cliente._id || !this.creditosTotales.length) return null;
    const creditosCliente = this.creditosTotales.filter((c: any) => {
      const cClienteId = typeof c.cliente === 'object' ? c.cliente?._id : c.cliente;
      return cClienteId === cliente._id;
    });
    if (creditosCliente.length > 0) {
      // Ordenar por ciclo desc y luego createdAt desc
      const ordenados = [...creditosCliente].sort((a: any, b: any) => (b.ciclo || 0) - (a.ciclo || 0));
      return ordenados[0];
    }
    return null;
  }

  getCicloCliente(cliente: any): number {
    const ultimo = this.getUltimoCreditoCliente(cliente);
    return ultimo?.ciclo || 1;
  }

  // --- LÓGICA DE FILTRADO Y SELECCIÓN ---

  onSearchCliente(event: any) {
    const term = (event.target.value || '').toLowerCase();
    this.showClienteSuggestions = true;

    if (!term.trim()) {
      this.clientesFiltrados = [];
      return;
    }

    this.clientesFiltrados = this.clientesTotales.filter(c =>
      `${c.nombre} ${c.apellidos || ''}`.toLowerCase().includes(term)
    );
  }

  seleccionarCliente(cliente: any) {
    this.clienteSeleccionado = cliente;
    const ultimoCredito = this.getUltimoCreditoCliente(cliente);
    this.ultimoCredito = ultimoCredito;

    // 1. EXTRAER Y FORMATEAR FECHA
    let fechaLimpia = '';
    const fechaOriginal = ultimoCredito?.fechaPrimerPago || cliente.fechaPrimerPago || cliente.createdAt;

    if (fechaOriginal) {
      const d = new Date(fechaOriginal);
      d.setMinutes(d.getMinutes() + d.getTimezoneOffset());
      fechaLimpia = d.toISOString().split('T')[0];
    }

    const ciclo = ultimoCredito?.ciclo || 1;
    const tasaInteres = (ultimoCredito?.tasaInteres !== undefined && ultimoCredito?.tasaInteres !== null)
      ? ultimoCredito.tasaInteres
      : 7;
    const montoSolicitado = ultimoCredito?.montoSolicitado !== undefined ? ultimoCredito.montoSolicitado : '';
    const equivalenciaMeses = ultimoCredito?.equivalenciaMeses || 4;
    const noPagos = ultimoCredito?.semanas || 16;
    const porcentajeGarantia = (ultimoCredito?.porcentajeGarantia !== undefined && ultimoCredito?.porcentajeGarantia !== null)
      ? ultimoCredito.porcentajeGarantia
      : 10;
    const garantiaPredial = ultimoCredito?.garantiaPredial || '';
    const tipoPago = ultimoCredito?.frecuenciaPago || cliente.tipoPago || 'Semanal';

    let grupoVal = cliente.grupo || ultimoCredito?.grupoOpcional || '';
    if (grupoVal && !this.gruposActivos.find(g => String(g._id) === String(grupoVal))) {
      const match = this.gruposActivos.find(g => (g.nombre || '').trim().toUpperCase() === String(grupoVal).trim().toUpperCase());
      if (match) {
        grupoVal = match._id;
      }
    }

    const diaDetectado = fechaLimpia ? this.obtenerDiaSemanaDeFecha(fechaLimpia) : null;
    const diaFinal = diaDetectado || cliente.diaPago || cliente.diaVisita || 'Lunes';

    // 2. PARCHEAR VALORES
    this.hojaControlIndForm.patchValue({
      idCliente: cliente._id,
      nombreCliente: `${cliente.nombre} ${cliente.apellidos || ''}`.trim(),
      asesor: cliente.asesor?._id || cliente.asesor || '',
      ciclo: ciclo,
      tasaInteres: tasaInteres,
      montoSolicitado: montoSolicitado,
      equivalenciaMeses: equivalenciaMeses,
      noPagos: noPagos,
      porcentajeGarantia: porcentajeGarantia,
      garantiaPredial: garantiaPredial,
      fechaPrimerPago: fechaLimpia,
      diaPago: diaFinal,
      tipoPago: tipoPago,
      horaVisita: cliente.horaVisita || '',
      nombreGrupo: grupoVal,
      estadoGrupo: ultimoCredito?.estadoGrupo || (ultimoCredito?.tipoCredito && ['CC', 'R', '8S', '16S'].includes(ultimoCredito.tipoCredito) ? ultimoCredito.tipoCredito : 'CC')
    });

    this.calcularPagoYTotal();
    this.showClienteSuggestions = false;
    this.cdr.detectChanges();
  }

  hideClienteSuggestions() {
    setTimeout(() => {
      this.showClienteSuggestions = false;
      this.cdr.detectChanges();
    }, 250);
  }

  // --- CÁLCULOS ---

  calcularPagoYTotal() {
    const values = this.hojaControlIndForm.getRawValue();
    const monto = values.montoSolicitado || 0;
    const tasa = values.tasaInteres || 0;
    const meses = values.equivalenciaMeses || 4;
    const noPagos = values.noPagos || 16;
    const porcentajeGarantia = values.porcentajeGarantia || 0;

    const garantiaCalculada = monto * (porcentajeGarantia / 100);

    if (noPagos > 0) {
      const interes = monto * (tasa / 100) * meses;
      const saldoTotal = interes + monto;
      const pagoPactado = saldoTotal / noPagos;

      this.hojaControlIndForm.patchValue({
        pagoPactado: Number(pagoPactado.toFixed(2)),
        garantia: Number(garantiaCalculada.toFixed(2)),
        saldoInicial: saldoTotal,
        semanas: noPagos
      }, { emitEvent: false });
    }
  }

  // --- CARGA DE DATOS ---

  cargarAsesores(): void {
    const userRole = localStorage.getItem('userRole') || '';
    const userStr = localStorage.getItem('user');
    let userCoordinacion = '';
    if (userStr) {
      try {
        const u = JSON.parse(userStr);
        userCoordinacion = (u.coordinacion && typeof u.coordinacion === 'object') ? String(u.coordinacion._id || u.coordinacion.id || '') : String(u.coordinacion || '');
      } catch (e) { }
    }

    this.grupoService.getAsesores().subscribe({
      next: (data) => {
        const allAsesores = Array.isArray(data) ? data : [];
        this.todosLosAsesores = allAsesores;
        if ((userRole === 'master' || userRole === 'superadmin' || userRole === 'coordinador' || userRole === 'ejecutiva') && userCoordinacion) {
          this.asesores = allAsesores.filter((a: any) => {
            const aCoord = a.coordinacion;
            const aCoordId = (aCoord && typeof aCoord === 'object') ? (aCoord._id || aCoord.id) : aCoord;
            return aCoordId && String(aCoordId) === String(userCoordinacion);
          });
        } else {
          this.asesores = allAsesores;
        }

        const currentAsesor = this.hojaControlIndForm.get('asesor')?.value;
        if (currentAsesor) {
          this.filtrarGruposPorAsesor(currentAsesor);
        }
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Error al cargar asesores:', err)
    });
  }

  cargarClientes(): void {
    this.clienteService.getClientes({ admin: true }).subscribe({
      next: (data) => {
        this.clientesTotales = data || [];
      },
      error: (err) => console.error('Error al cargar clientes:', err)
    });
  }

  cargarCreditos(): void {
    this.clienteService.getCreditos().subscribe({
      next: (res) => {
        this.creditosTotales = res?.creditos || res || [];
      },
      error: (err) => console.error('Error al cargar créditos:', err)
    });
  }

  cargarGrupos(): void {
    this.grupoService.getGrupos().subscribe({
      next: (data: any) => {
        this.gruposActivos = Array.isArray(data?.grupos || data) ? (data.grupos || data) : [];
        const currentAsesor = this.hojaControlIndForm.get('asesor')?.value;
        if (currentAsesor) {
          this.filtrarGruposPorAsesor(currentAsesor);
        }
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Error al cargar grupos:', err)
    });
  }

  // --- GUARDADO ---

  guardar() {
    if (this.hojaControlIndForm.valid) {
      const val = { ...this.hojaControlIndForm.value };
      if (val.fechaPrimerPago) {
        const diaDetectado = this.obtenerDiaSemanaDeFecha(val.fechaPrimerPago);
        if (diaDetectado && (!val.diaPago || val.diaPago === 'Lunes')) {
          val.diaPago = diaDetectado;
        }
      }
      val.diaVisita = val.diaPago;

      Swal.fire({
        title: 'Guardando...',
        text: 'Por favor espera.',
        allowOutsideClick: false,
        didOpen: () => Swal.showLoading()
      });

      this.clienteService.crearClienteIndividual(val).subscribe({
        next: (response: any) => {
          const clienteIdGuardado = response?._id || response?.cliente?._id || val.idCliente;
          const cicloGuardado = val.ciclo || 1;
          const asesorObj = this.asesores.find(a => String(a._id) === String(val.asesor));
          const asesorNombre = asesorObj ? (asesorObj.nombre || asesorObj.username || '-') : '-';
          const fmtI = (n: number) => (Number(n) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

          const previewIndHtml = `
            <div style="text-align:left;font-size:12px;color:#334155;line-height:1.55;margin-top:8px;">
              <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <div style="grid-column:span 2;"><strong>Cliente:</strong> ${(val.nombreCliente || '-').toUpperCase()}</div>
                <div><strong>Asesor:</strong> ${asesorNombre}</div>
                <div><strong>Ciclo / Estado:</strong> Ciclo ${cicloGuardado} · ${val.estadoGrupo || 'CC'}</div>
                <div><strong>Grupo (Opcional):</strong> ${val.nombreGrupo || 'Ninguno'}</div>
                <div><strong>Tipo / No. Pagos:</strong> ${val.tipoPago || 'Semanal'} (${val.noPagos || 16})</div>
                <div><strong>Día / Hora:</strong> ${val.diaPago || '-'} ${val.horaVisita || ''}</div>
                <div><strong>1er Pago:</strong> ${val.fechaPrimerPago || '-'}</div>
                <div><strong>Monto Solicitado:</strong> $${fmtI(val.montoSolicitado)}</div>
                <div><strong>Tasa / Meses:</strong> ${val.tasaInteres ?? 0}% · ${val.equivalenciaMeses || 4} m</div>
                <div><strong>Garantía (${val.porcentajeGarantia ?? 10}%):</strong> $${fmtI(val.garantia)}</div>
                <div><strong>Saldo Inicial:</strong> $${fmtI(val.saldoInicial)}</div>
                <div style="grid-column:span 2;border-top:1px dashed #cbd5e1;padding-top:8px;margin-top:4px;display:flex;justify-content:space-between;align-items:baseline;">
                  <span style="font-weight:800;text-transform:uppercase;">Pago Pactado:</span>
                  <span style="font-size:18px;font-weight:900;color:#2563eb;">$${fmtI(val.pagoPactado)}</span>
                </div>
              </div>
            </div>
          `;

          if (response?.offline) {
            Swal.fire({
              icon: 'info',
              title: 'Guardado temporalmente',
              width: 540,
              html: `<p style="font-size:13px;color:#475569;margin-bottom:6px;">Se guardó localmente y se sincronizará al recuperar conexión.</p>${previewIndHtml}`,
              confirmButtonText: 'Aceptar',
              confirmButtonColor: '#3085d6'
            });
          } else {
            Swal.fire({
              icon: 'success',
              title: '¡Registro Guardado!',
              width: 540,
              html: `<p style="font-size:13px;color:#475569;margin-bottom:6px;">Vista previa de los datos guardados:</p>${previewIndHtml}`,
              confirmButtonText: 'Aceptar',
              confirmButtonColor: '#3085d6',
              showDenyButton: Boolean(clienteIdGuardado),
              denyButtonText: 'Ver Hoja',
              denyButtonColor: '#7c3aed'
            }).then((resModal) => {
              if (resModal.isDenied && clienteIdGuardado) {
                const estadoGrupoParam = val.estadoGrupo ? `&estadoGrupo=${encodeURIComponent(val.estadoGrupo)}` : '';
                const url = `${environment.apiUrl}/creditos/hoja-control-individual/${clienteIdGuardado}/${cicloGuardado}?preview=true&llena=true&puedeDescargar=true${estadoGrupoParam}`;
                window.open(url, '_blank');
              }
            });
          }

          this.cargarClientes();
          this.cargarCreditos();
          this.cancelar();
        },
        error: (err) => {
          Swal.fire({ icon: 'error', title: 'Error', text: err.message });
        }
      });
    } else {
      this.hojaControlIndForm.markAllAsTouched();
      Swal.fire({
        icon: 'warning',
        title: 'Campos incompletos',
        text: 'Por favor completa todos los campos obligatorios antes de guardar.',
        confirmButtonColor: '#f59e0b'
      });
    }
  }

  cancelar() {
    this.hojaControlIndForm.reset({
      ciclo: 1,
      tasaInteres: 7,
      equivalenciaMeses: 4,
      tipoPago: 'Semanal',
      noPagos: 16,
      diaPago: 'Lunes',
      horaVisita: '',
      horarioAtencion: '',
      porcentajeGarantia: 10,
      nombreGrupo: '',
      estadoGrupo: 'CC'
    });
    this.gruposFiltradosPorAsesor = [];
    this.clientesFiltrados = [];
    this.ultimoCredito = null;
    this.clienteSeleccionado = null;
  }

  abrirModalCancelarCredito(): void {
    if (!this.ultimoCredito) return;

    const saldo = this.ultimoCredito.saldoPendiente || 0;

    Swal.fire({
      title: 'Cancelar Crédito por Justificación',
      html: `
        <div class="text-left text-sm space-y-3">
          <p class="text-slate-700">Vas a saldar a <strong class="text-emerald-700">$0.00</strong> el crédito previo de:<br><strong class="text-blue-700 text-base">${this.clienteSeleccionado?.nombre} ${this.clienteSeleccionado?.apellidos || ''}</strong></p>
          <div class="bg-amber-50 p-2.5 rounded-xl border border-amber-200">
            <p class="text-xs text-amber-800 font-bold uppercase tracking-wide">Saldo pendiente anterior a liquidar:</p>
            <p class="text-lg font-black text-red-600 font-mono">$${Number(saldo).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
          </div>
          
          <div class="mt-3">
            <label class="block text-xs font-bold text-slate-700 uppercase mb-1">Motivo de Justificación *</label>
            <select id="swal-motivo-hoja-ind" class="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-blue-600 focus:bg-white focus:ring-2 focus:ring-blue-100">
              <option value="CANCELACION_REFILL">Cancelación por Refill</option>
              <option value="CAMBIO_CICLO">Cancelación por Cambio de Ciclo</option>
              <option value="OTRO">Otro ajuste justificado</option>
            </select>
          </div>

          <div class="mt-2">
            <label class="block text-xs font-bold text-slate-700 uppercase mb-1">Nota adicional (opcional)</label>
            <input id="swal-notas-hoja-ind" type="text" placeholder="Ej. El saldo pendiente se incluyó en nuevo crédito..." class="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-sm outline-none focus:border-blue-600 focus:bg-white focus:ring-2 focus:ring-blue-100">
          </div>
          
          <p class="text-[11px] text-slate-500 mt-2 italic">
            * El crédito anterior pasará a estado Liquidado con saldo $0. El historial de pagos previos se mantendrá para auditoría.
          </p>
        </div>
      `,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, saldar y justificar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#d97706',
      cancelButtonColor: '#64748b',
      preConfirm: () => {
        const selectEl = document.getElementById('swal-motivo-hoja-ind') as HTMLSelectElement;
        const inputEl = document.getElementById('swal-notas-hoja-ind') as HTMLInputElement;
        const motivo = selectEl ? selectEl.value : 'CANCELACION_REFILL';
        const notas = inputEl ? inputEl.value.trim() : '';
        return { motivo, notas };
      }
    }).then((result) => {
      if (result.isConfirmed && result.value) {
        const { motivo, notas } = result.value;
        const justificacion = motivo === 'CAMBIO_CICLO'
          ? 'Cancelación por Cambio de Ciclo'
          : (motivo === 'CANCELACION_REFILL' ? 'Cancelación por Refill' : 'Ajuste Justificado');

        Swal.fire({
          title: 'Procesando...',
          text: 'Saldando crédito con justificación...',
          allowOutsideClick: false,
          didOpen: () => Swal.showLoading()
        });

        this.grupoService.cancelarCreditoJustificado(this.ultimoCredito._id, { motivo, justificacion, notas }).subscribe({
          next: () => {
            // Actualizar localmente el crédito
            this.ultimoCredito.saldoPendiente = 0;
            this.ultimoCredito.estado = 'Liquidado';
            this.ultimoCredito.motivoCancelacion = motivo;
            this.ultimoCredito.justificacionCancelacion = notas ? `${justificacion}: ${notas}` : justificacion;

            Swal.fire({
              icon: 'success',
              title: 'Crédito Anterior Saldado a $0',
              text: 'El crédito anterior ha sido cerrado en $0. Ya puedes continuar con el registro del nuevo crédito.',
              confirmButtonColor: '#2563eb'
            });
            this.cargarCreditos(); // Recargar créditos
          },
          error: (err: any) => {
            console.error('Error al cancelar crédito justificado', err);
            Swal.fire({
              icon: 'error',
              title: 'Error',
              text: err?.error?.msg || 'No se pudo procesar la cancelación justificada.',
              confirmButtonColor: '#dc2626'
            });
          }
        });
      }
    });
  }
}