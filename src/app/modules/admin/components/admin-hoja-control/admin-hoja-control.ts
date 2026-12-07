import { Component, OnInit, Inject, PLATFORM_ID, ChangeDetectorRef } from '@angular/core';
import { FormBuilder, FormGroup, FormArray, ReactiveFormsModule, FormsModule, Validators } from '@angular/forms';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import Swal from 'sweetalert2';
import { GrupoService } from '../../../../core/services/grupo.service';
import { UppercaseDirective } from '../../uppercase.directive';
import { environment } from '../../../../../environments/environment';

@Component({
  selector: 'app-admin-hoja-control',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, UppercaseDirective],
  templateUrl: './admin-hoja-control.html',
  styleUrl: './admin-hoja-control.css',
})
export class AdminHojaControl implements OnInit {
  hojaControlForm: FormGroup;

  asesores: any[] = [];
  gruposLocales: any[] = [];
  miembrosLocales: any[] = [];
  creditosLocales: any[] = [];

  // Bandera para evitar que valueChanges interfiera con la selección programática
  private _seleccionandoGrupo = false;

  // Autocomplete bindings
  filteredGrupos: any[] = [];
  filteredMiembros: any[][] = []; // Un arreglo por cada integrante
  showGrupoSuggestions: boolean = false;
  showMiembroSuggestions: boolean[] = [];

  semanasDisponibles: { numero: number, fechaStr: string, fechaValue: string }[] = [];
  semanaSeleccionada: string = '';
  grupo: any;

  constructor(
    @Inject(PLATFORM_ID) private platformId: Object,
    private fb: FormBuilder,
    private grupoService: GrupoService,
    private cdr: ChangeDetectorRef
  ) {
    this.hojaControlForm = this.fb.group({
      grupoId: [''],
      nombreGrupo: ['', Validators.required],
      clave: ['', Validators.required],
      asesor: ['', Validators.required],
      cicloActual: [1, [Validators.required, Validators.min(1)]],
      tasa: [0, [Validators.required, Validators.min(0)]],
      plazoSemanas: [16, [Validators.required, Validators.min(1)]],
      plazoMeses: [4, [Validators.required, Validators.min(1)]],
      estadoGrupo: ['CC', Validators.required],
      diaVisita: ['Lunes', Validators.required],
      fechaPrimerPago: ['', Validators.required],
      horaVisita: ['', Validators.required],
      porcentajeGarantia: [5, [Validators.min(0)]],
      integrantes: this.fb.array([])
    });
  }

  ngOnInit() {
    if (isPlatformBrowser(this.platformId)) {
      this.cargarAsesores();
      this.cargarGrupos();
      this.cargarMiembros();
      this.cargarCreditos();

    }
    this.addIntegrante(); // Añadir un integrante por defecto al inicio
    this.setupSubscriptions();
  }

  setupSubscriptions() {
    this.hojaControlForm.get('nombreGrupo')?.valueChanges.subscribe(val => {
      // Si la selección es programática, ignorar para no interferir
      if (this._seleccionandoGrupo) return;
      this.filtrarGrupos(val);
      // Si el usuario edita el nombre, verificar si coincide con alguno existente
      const currentGrupoId = this.hojaControlForm.get('grupoId')?.value;
      const grupoCoincidente = this.gruposLocales.find(g => g.nombre?.toLowerCase() === val?.toLowerCase());
      if (grupoCoincidente) {
        this.hojaControlForm.get('grupoId')?.setValue(grupoCoincidente._id, { emitEvent: false });
        if (!this.hojaControlForm.get('clave')?.value && grupoCoincidente.clave) {
          this.hojaControlForm.get('clave')?.setValue(grupoCoincidente.clave, { emitEvent: false });
        }
      } else if (currentGrupoId && !this.gruposLocales.find(g => g.nombre === val && g._id === currentGrupoId)) {
        this.hojaControlForm.get('grupoId')?.setValue('', { emitEvent: false });
        // this.hojaControlForm.get('fechaPrimerPago')?.disable();
        this.hojaControlForm.get('fechaPrimerPago')?.setValue('');
        this.semanasDisponibles = [];
      }
    });

    this.hojaControlForm.get('clave')?.valueChanges.subscribe(claveVal => {
      if (claveVal) {
        const claveBuscada = String(claveVal).trim();
        const grupoPorClave = this.gruposLocales.find(g => String(g.clave).trim() === claveBuscada);
        if (grupoPorClave) {
          this.hojaControlForm.get('grupoId')?.setValue(grupoPorClave._id, { emitEvent: false });
        }
      }
    });

    // Escuchar cambios en la tasa general, semanas y meses para recalcular todos
    this.hojaControlForm.valueChanges.subscribe((value) => {
      // Evitar loop infinito si no es necesario (por eso verificamos en el formArray individual)
      // Pero para tasa, si cambia la tasa general, actualizamos las individuales si queremos
      // Dejaremos que individualmente se recalcule la tabla
    });

    this.hojaControlForm.get('tasa')?.valueChanges.subscribe(tasaValor => {
      // Al cambiar la tasa general, actualizamos la tasa de todos los integrantes
      this.integrantes.controls.forEach(ctrl => {
        ctrl.get('tasaInteres')?.setValue(tasaValor, { emitEvent: true });
      });
    });

    // Calcular plazoMeses automáticamente cuando cambia plazoSemanas
    this.hojaControlForm.get('plazoSemanas')?.valueChanges.subscribe((semanas) => {
      const numSemanas = Number(semanas) || 0;
      const meses = numSemanas > 0 ? Math.round(numSemanas / 4) : 0;
      this.hojaControlForm.get('plazoMeses')?.setValue(meses, { emitEvent: false });
      this.recularTodosLosPagos();
      const fecha = this.hojaControlForm.get('fechaPrimerPago')?.value;
      if (fecha) {
        this.generarSemanasOpcionales(fecha, numSemanas || 16);
      }
    });

    this.hojaControlForm.get('plazoMeses')?.valueChanges.subscribe(() => {
      this.recularTodosLosPagos();
      const fecha = this.hojaControlForm.get('fechaPrimerPago')?.value;
      const semanas = Number(this.hojaControlForm.get('plazoSemanas')?.value) || 16;
      if (fecha) {
        this.generarSemanasOpcionales(fecha, semanas);
      }
    });

    this.hojaControlForm.get('fechaPrimerPago')?.valueChanges.subscribe((fecha) => {
      const semanas = Number(this.hojaControlForm.get('plazoSemanas')?.value) || 16;
      if (fecha) {
        const diaDetectado = this.obtenerDiaSemanaDeFecha(fecha);
        if (diaDetectado) {
          this.hojaControlForm.get('diaVisita')?.setValue(diaDetectado, { emitEvent: false });
        }
        this.generarSemanasOpcionales(fecha, semanas);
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

  recularTodosLosPagos() {
    this.integrantes.controls.forEach(ctrl => {
      this.calcularPagoPactado(ctrl as FormGroup);
    });
  }

  calcularPagoPactado(integranteForm: FormGroup) {
    const monto = Number(integranteForm.get('montoSolicitado')?.value) || 0;
    const tasa = Number(integranteForm.get('tasaInteres')?.value) || 0;
    const semanas = Number(this.hojaControlForm.get('plazoSemanas')?.value) || 16;
    const meses = Number(this.hojaControlForm.get('plazoMeses')?.value) || 0;

    if (semanas > 0) {
      // (((Monto * (Tasa/100)) * Meses) + Monto) / Semanas
      const interes = monto * (tasa / 100) * meses;
      const saldoTotal = interes + monto;
      const pagoPactado = Math.ceil(saldoTotal / semanas);

      integranteForm.get('pagoPactado')?.setValue(pagoPactado, { emitEvent: false });
      integranteForm.get('st')?.setValue(pagoPactado * semanas, { emitEvent: false });
    }
  }

  cargarAsesores(): void {
    const userRole = (localStorage.getItem('userRole') || '').toLowerCase();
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
        if (data && Array.isArray(data)) {
          if ((userRole === 'master' || userRole === 'superadmin' || userRole === 'coordinador' || userRole === 'ejecutiva') && userCoordinacion) {
            this.asesores = data.filter((a: any) => {
              const aCoord = a.coordinacion;
              const aCoordId = (aCoord && typeof aCoord === 'object') ? (aCoord._id || aCoord.id) : aCoord;
              return aCoordId && String(aCoordId) === String(userCoordinacion);
            });
          } else {
            this.asesores = data;
          }
        } else {
          this.asesores = [];
        }
      },
      error: (err) => {
        console.error('Error al cargar asesores:', err);
        this.asesores = [];
      }
    });
  }

  cargarGrupos(forceRefresh = false): void {
    this.grupoService.getGrupos(forceRefresh).subscribe({
      next: (data) => {
        this.gruposLocales = data || [];
      },
      error: (err) => console.error('Error al cargar grupos', err)
    });
  }

  cargarMiembros(forceRefresh = false): void {
    this.grupoService.getMiembros(forceRefresh).subscribe({
      next: (data) => {
        this.miembrosLocales = data || [];
      },
      error: (err) => console.error('Error al cargar miembros', err)
    });
  }

  cargarCreditos(forceRefresh = false): void {
    this.grupoService.getCreditos({ admin: true }, forceRefresh).subscribe({
      next: (res) => {
        this.creditosLocales = res?.creditos || res || [];
        // Si el usuario ya había seleccionado un grupo antes de que terminaran de cargar los créditos,
        // re-aplicar el grupo para rellenar montos, ciclo y fechaPrimerPago.
        const grupoIdActual = this.hojaControlForm.get('grupoId')?.value;
        if (grupoIdActual && this.creditosLocales.length > 0) {
          const grupoActual = this.gruposLocales.find(g => String(g._id) === String(grupoIdActual));
          if (grupoActual) {
            const primerMonto = this.integrantes.at(0)?.get('montoSolicitado')?.value;
            const fechaActual = this.hojaControlForm.get('fechaPrimerPago')?.value;
            if (!primerMonto || !fechaActual) {
              this.seleccionarGrupo(grupoActual);
            }
          }
        }
      },
      error: (err) => console.error('Error al cargar créditos', err)
    });
  }


  // --- AUTOCOMPLETADO GRUPOS ---
  filtrarGrupos(termino: string | null | undefined) {
    if (!termino || termino.trim() === '') {
      this.filteredGrupos = this.gruposLocales.slice(0, 10);
      return;
    }
    const lower = termino.toLowerCase();
    this.filteredGrupos = this.gruposLocales
      .filter(g => g.nombre.toLowerCase().includes(lower))
      .slice(0, 10);
  }

  // --- HELPERS PARA OBTENER ÚLTIMO CICLO Y TASA ---
  getCicloGrupo(grupo: any): number {
    if (!grupo) return 1;
    const miembros: any[] = Array.isArray(grupo.integrantes) ? grupo.integrantes : [];
    const miembrosIds = miembros.map(m => (typeof m === 'object' ? m._id : m));

    const creditosGrupo = this.creditosLocales.filter(c => {
      const cId = typeof c.miembro === 'object' ? c.miembro?._id : c.miembro;
      return miembrosIds.includes(cId);
    });

    if (creditosGrupo.length > 0) {
      const maxCiclo = Math.max(...creditosGrupo.map(c => c.ciclo || 1));
      return maxCiclo > 0 ? maxCiclo : 1;
    }
    return grupo.cicloActual || 1;
  }

  getTasaGrupo(grupo: any): number {
    if (!grupo) return 7;
    const miembros: any[] = Array.isArray(grupo.integrantes) ? grupo.integrantes : [];
    const miembrosIds = miembros.map(m => (typeof m === 'object' ? m._id : m));

    const creditosGrupo = this.creditosLocales.filter(c => {
      const cId = typeof c.miembro === 'object' ? c.miembro?._id : c.miembro;
      return miembrosIds.includes(cId);
    });

    if (creditosGrupo.length > 0) {
      const creditosOrdenados = [...creditosGrupo].sort((a, b) => (b.ciclo || 0) - (a.ciclo || 0));
      if (creditosOrdenados[0].tasaInteres !== undefined && creditosOrdenados[0].tasaInteres !== null) {
        return creditosOrdenados[0].tasaInteres;
      }
    }
    return grupo.tasa || 7;
  }

  seleccionarGrupo(grupo: any) {
    // Ocultar sugerencias INMEDIATAMENTE al seleccionar
    this.showGrupoSuggestions = false;
    this.filteredGrupos = [];
    this._seleccionandoGrupo = true;

    const grupoIdStr = String(grupo._id || '');

    // Patch inmediato de los datos básicos del grupo para que la selección se refleje al instante
    const cicloInicial = this.getCicloGrupo(grupo);
    const tasaInicial = this.getTasaGrupo(grupo);
    this.hojaControlForm.patchValue({
      grupoId: grupo._id,
      nombreGrupo: grupo.nombre,
      clave: grupo.clave,
      asesor: typeof grupo.asesor === 'object' ? grupo.asesor?._id : grupo.asesor,
      cicloActual: cicloInicial,
      tasa: tasaInicial,
      plazoSemanas: grupo.plazoSemanas || 16,
      plazoMeses: grupo.plazoMeses || 4,
      diaVisita: grupo.diaVisita || 'Lunes',
      fechaPrimerPago: grupo.fechaPrimerPago || '',
      horaVisita: grupo.horaVisita || '',
      porcentajeGarantia: grupo.porcentajeGarantia || 5
    }, { emitEvent: false });

    // Liberar bandera inmediatamente después del patchValue síncrono
    this._seleccionandoGrupo = false;

    const aplicarDatosCompletos = (grupoFuente: any, creditosFuente: any[]) => {
      // Asegurar que los créditos del grupo estén disponibles en creditosLocales para addIntegrante()
      if (Array.isArray(creditosFuente) && creditosFuente.length > 0) {
        const idsExistentes = new Set(this.creditosLocales.map(c => String(c._id)));
        const nuevos = creditosFuente.filter(c => c._id && !idsExistentes.has(String(c._id)));
        if (nuevos.length > 0) {
          this.creditosLocales = [...this.creditosLocales, ...nuevos];
        }
      }

      const miembrosParaFecha: any[] = Array.isArray(grupoFuente.integrantes) ? grupoFuente.integrantes : [];
      const miembrosIds = miembrosParaFecha.map(m => String(typeof m === 'object' ? (m._id || m) : m));
      const creditosGrupo = this.creditosLocales.filter(c => {
        const cId = c.miembro ? String(typeof c.miembro === 'object' ? (c.miembro._id || c.miembro) : c.miembro) : null;
        return cId && miembrosIds.includes(cId);
      });

      const ultimoCiclo = creditosGrupo.length > 0
        ? this.getCicloGrupo(grupoFuente)
        : (grupoFuente.cicloActual || grupo.cicloActual || 1);
      const ultimaTasa = creditosGrupo.length > 0
        ? this.getTasaGrupo(grupoFuente)
        : (grupoFuente.tasa || grupo.tasa || 7);

      this.hojaControlForm.patchValue({
        cicloActual: ultimoCiclo,
        tasa: ultimaTasa
      }, { emitEvent: false });

      if (creditosGrupo.length > 0) {
        const maxCiclo = Math.max(...creditosGrupo.map(c => c.ciclo || 0));
        const creditosCicloMax = creditosGrupo.filter(c => c.ciclo === maxCiclo);
        const tipoMasReciente = creditosCicloMax[0]?.estadoGrupo || creditosCicloMax[0]?.tipoCredito || 'CC';
        this.hojaControlForm.get('estadoGrupo')?.setValue(tipoMasReciente, { emitEvent: false });
      } else {
        this.hojaControlForm.get('estadoGrupo')?.setValue('CC', { emitEvent: false });
      }

      // Resolver la fechaPrimerPago: primero del grupo, luego del crédito de algún miembro
      let fechaFuenteISO: string | null = null;
      if (grupoFuente.fechaPrimerPago) {
        const d = new Date(grupoFuente.fechaPrimerPago);
        d.setMinutes(d.getMinutes() + d.getTimezoneOffset());
        fechaFuenteISO = d.toISOString().split('T')[0];
      } else if (creditosGrupo.length > 0) {
        const creditosOrdenados = [...creditosGrupo].sort((a, b) => (b.ciclo || 0) - (a.ciclo || 0));
        const credConFecha = creditosOrdenados.find(c => c.fechaPrimerPago);
        if (credConFecha?.fechaPrimerPago) {
          const d = new Date(credConFecha.fechaPrimerPago);
          d.setMinutes(d.getMinutes() + d.getTimezoneOffset());
          fechaFuenteISO = d.toISOString().split('T')[0];
        }
      }

      if (fechaFuenteISO) {
        this.hojaControlForm.get('fechaPrimerPago')?.setValue(fechaFuenteISO, { emitEvent: false });
        const diaDetectado = this.obtenerDiaSemanaDeFecha(fechaFuenteISO);
        if (diaDetectado) {
          this.hojaControlForm.get('diaVisita')?.setValue(diaDetectado, { emitEvent: false });
        }
      }

      this.generarSemanasOpcionales(fechaFuenteISO || grupoFuente.fechaPrimerPago, grupoFuente.plazoSemanas || 16);

      // Resolver integrantes completos
      const miembrosRaw: any[] = Array.isArray(grupoFuente.integrantes) ? grupoFuente.integrantes : [];
      const miembrosMap = new Map(this.miembrosLocales.map(ml => [String(ml._id), ml]));
      let miembros: any[] = miembrosRaw
        .map(m => {
          if (m && typeof m === 'object' && m.nombre) return m;
          const id = String(typeof m === 'object' ? (m?._id || m) : m);
          return miembrosMap.get(id) || null;
        })
        .filter(Boolean);

      if (miembros.length === 0 && grupoIdStr) {
        miembros = this.miembrosLocales.filter(ml => {
          const gId = typeof ml.grupo === 'object' ? (ml.grupo?._id || ml.grupo) : ml.grupo;
          return gId && String(gId) === grupoIdStr;
        });
      }

      this.integrantes.clear();
      this.filteredMiembros = [];
      this.showMiembroSuggestions = [];

      if (miembros.length > 0) {
        miembros.forEach(m => this.addIntegrante(m, ultimoCiclo));
      } else {
        this.addIntegrante();
      }
      this.cdr.markForCheck();
      try { this.cdr.detectChanges(); } catch { }
    };

    // Verificar si ya tenemos miembros resueltos y créditos cargados localmente
    const miembrosRaw: any[] = Array.isArray(grupo.integrantes) ? grupo.integrantes : [];
    const miembrosMap = new Map(this.miembrosLocales.map(ml => [String(ml._id), ml]));
    const tieneMiembrosResueltos = miembrosRaw.some(m => (m && typeof m === 'object' && m.nombre) || miembrosMap.has(String(typeof m === 'object' ? (m?._id || m) : m)));

    if (this.creditosLocales.length > 0 && tieneMiembrosResueltos) {
      aplicarDatosCompletos(grupo, []);
    } else if (grupoIdStr) {
      // Consultar solo este grupo por ID (incluye integrantes populados y sus créditos en ~20ms)
      this.grupoService.getGrupoById(grupoIdStr).subscribe({
        next: (grupoCompleto: any) => {
          const creditosDelGrupo = Array.isArray(grupoCompleto?.creditos) ? grupoCompleto.creditos : [];
          aplicarDatosCompletos(grupoCompleto || grupo, creditosDelGrupo);
          // Si el backend aún no devuelve creditos en getGrupoById y creditosLocales sigue vacío,
          // cargar créditos para completar montos y fechaPrimerPago
          if (creditosDelGrupo.length === 0 && this.creditosLocales.length === 0) {
            this.grupoService.getCreditos({ admin: true }, false).subscribe({
              next: (res) => {
                this.creditosLocales = res?.creditos || res || [];
                if (this.creditosLocales.length > 0) {
                  aplicarDatosCompletos(grupoCompleto || grupo, []);
                }
              }
            });
          }
        },
        error: () => {
          aplicarDatosCompletos(grupo, []);
        }
      });
    } else {
      aplicarDatosCompletos(grupo, []);
    }
  }

  onSemanaChange(fechaValue: string) {
    this.hojaControlForm.get('fechaPrimerPago')?.setValue(fechaValue);
  }

  generarSemanasOpcionales(fechaInicio: string, cantidad: number) {
    this.semanasDisponibles = [];
    if (!fechaInicio || !cantidad) return;

    let baseDate = new Date(fechaInicio);
    baseDate.setMinutes(baseDate.getMinutes() + baseDate.getTimezoneOffset());

    const semanas = Number(this.hojaControlForm.get('plazoSemanas')?.value) || cantidad || 16;
    const meses = Number(this.hojaControlForm.get('plazoMeses')?.value) || 4;
    const pasoDias = (semanas === 8 && meses === 4) || (meses > 0 && (semanas / meses) <= 2.5 && semanas < 16) ? 14 : 7;

    for (let i = 0; i < cantidad; i++) {
      let d = new Date(baseDate);
      d.setDate(baseDate.getDate() + (i * pasoDias));

      this.semanasDisponibles.push({
        numero: i + 1,
        fechaStr: d.toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' }),
        fechaValue: d.toISOString().split('T')[0]
      });
    }
  }

  hideGrupoSuggestions() {
    setTimeout(() => this.showGrupoSuggestions = false, 200);
  }

  // --- AUTOCOMPLETADO MIEMBROS ---
  filtrarMiembros(termino: string | null | undefined, index: number) {
    const lower = termino ? termino.toLowerCase() : '';
    const grupoIdSeleccionado = this.hojaControlForm.get('grupoId')?.value;

    // Si hay un grupo seleccionado, filtramos preferentemente por los miembros de ese grupo.
    let miembrosDisponibles = this.miembrosLocales;
    if (grupoIdSeleccionado) {
      miembrosDisponibles = this.miembrosLocales.filter(m => {
        const mgId = typeof m.grupo === 'object' ? m.grupo?._id : m.grupo;
        return mgId === grupoIdSeleccionado;
      });
    }

    if (!termino || termino.trim() === '') {
      this.filteredMiembros[index] = miembrosDisponibles.slice(0, 15);
      return;
    }

    this.filteredMiembros[index] = miembrosDisponibles
      .filter(m => m.nombre.toLowerCase().includes(lower) || m.apellidos.toLowerCase().includes(lower))
      .slice(0, 10);
  }

  seleccionarMiembro(miembro: any, index: number) {
    const cicloReferencia = this.hojaControlForm.get('cicloActual')?.value || 1;
    let creditoActivo: any = null;
    const mIdStr = String(miembro?._id || miembro || '');
    if (mIdStr && this.creditosLocales.length > 0) {
      const creditosMiembro = this.creditosLocales.filter(c => {
        const cMiembroId = c.miembro ? String(typeof c.miembro === 'object' ? (c.miembro._id || c.miembro) : c.miembro) : null;
        return cMiembroId && cMiembroId === mIdStr;
      });
      if (creditosMiembro.length > 0) {
        creditosMiembro.sort((a, b) => (b.ciclo || 0) - (a.ciclo || 0));
        creditoActivo = creditosMiembro.find(c => c.ciclo === cicloReferencia) || creditosMiembro[0];
      }
    }

    const ctrl = this.integrantes.at(index);
    ctrl.patchValue({
      miembroId: miembro._id,
      creditoId: creditoActivo?._id || null,
      nombre: miembro.nombre,
      apellidos: miembro.apellidos,
      cargo: this.mapearCargo(miembro.rol),
      tipoCredito: creditoActivo?.tipoCredito || 'CC',
      montoSolicitado: creditoActivo?.montoSolicitado ?? 0,
      tasaInteres: creditoActivo?.tasaInteres ?? this.hojaControlForm.get('tasa')?.value ?? 0
    });
    this.calcularPagoPactado(ctrl as FormGroup);
    this.showMiembroSuggestions[index] = false;
  }

  hideMiembroSuggestions(index: number) {
    setTimeout(() => this.showMiembroSuggestions[index] = false, 200);
  }

  get integrantes(): FormArray {
    return this.hojaControlForm.get('integrantes') as FormArray;
  }

  addIntegrante(miembro?: any, cicloObjetivo?: number) {
    // Obtener la tasa general actual para asignarla por defecto
    const tasaGeneralActual = this.hojaControlForm.get('tasa')?.value || 0;
    const cicloReferencia = cicloObjetivo || this.hojaControlForm.get('cicloActual')?.value || 1;

    // Buscar el crédito del miembro para ese ciclo o el más reciente
    let creditoActivo: any = null;
    const mIdStr = String(miembro?._id || miembro || '');
    if (mIdStr && this.creditosLocales.length > 0) {
      const creditosMiembro = this.creditosLocales.filter(c => {
        const cMiembroId = c.miembro ? String(typeof c.miembro === 'object' ? (c.miembro._id || c.miembro) : c.miembro) : null;
        return cMiembroId && cMiembroId === mIdStr;
      });
      if (creditosMiembro.length > 0) {
        creditosMiembro.sort((a, b) => (b.ciclo || 0) - (a.ciclo || 0));
        creditoActivo = creditosMiembro.find(c => c.ciclo === cicloReferencia) || creditosMiembro[0];
      }
    }

    const integranteForm = this.fb.group({
      miembroId: [miembro?._id || (typeof miembro === 'string' ? miembro : '')],
      creditoId: [creditoActivo?._id || null],
      nombre: [miembro?.nombre || '', Validators.required],
      apellidos: [miembro?.apellidos || '', Validators.required],
      tipoCredito: [creditoActivo?.tipoCredito || 'CC', Validators.required],
      cargo: [this.mapearCargo(miembro?.rol), Validators.required],
      montoSolicitado: [creditoActivo?.montoSolicitado ?? 0, [Validators.required, Validators.min(0)]],
      pagoPactado: [creditoActivo?.pagoPactado ?? 0, [Validators.required, Validators.min(0)]],
      tasaInteres: [creditoActivo?.tasaInteres ?? tasaGeneralActual, [Validators.required, Validators.min(0)]],
      st: [creditoActivo?.saldoTotal ?? 0, [Validators.min(0)]]
    });

    // Autocomplete listeners
    const i = this.integrantes.length;
    this.filteredMiembros.push([]);
    this.showMiembroSuggestions.push(false);

    integranteForm.get('nombre')?.valueChanges.subscribe(val => {
      this.filtrarMiembros(val, i);
      const currentMiembroId = integranteForm.get('miembroId')?.value;
      if (currentMiembroId && !this.miembrosLocales.find(m => m.nombre === val && m._id === currentMiembroId)) {
        integranteForm.get('miembroId')?.setValue('', { emitEvent: false });
        integranteForm.get('creditoId')?.setValue(null, { emitEvent: false });
      }
    });

    // Suscripción para recalcular si cambia el monto o la tasa individual
    integranteForm.get('montoSolicitado')?.valueChanges.subscribe(() => {
      this.calcularPagoPactado(integranteForm);
    });
    integranteForm.get('tasaInteres')?.valueChanges.subscribe(() => {
      this.calcularPagoPactado(integranteForm);
    });
    integranteForm.get('pagoPactado')?.valueChanges.subscribe(pago => {
      const semanas = this.hojaControlForm.get('plazoSemanas')?.value || 16;
      const stCalculado = (Number(pago) || 0) * semanas;
      integranteForm.get('st')?.setValue(stCalculado, { emitEvent: false });
    });
    integranteForm.get('st')?.valueChanges.subscribe(stVal => {
      const semanas = this.hojaControlForm.get('plazoSemanas')?.value || 16;
      if (semanas > 0) {
        const pagoPactado = Math.ceil((Number(stVal) || 0) / semanas);
        integranteForm.get('pagoPactado')?.setValue(pagoPactado, { emitEvent: false });
      }
    });

    this.integrantes.push(integranteForm);
    this.calcularPagoPactado(integranteForm); // Calcular inicial
  }

  removeIntegrante(index: number) {
    this.integrantes.removeAt(index);
    this.filteredMiembros.splice(index, 1);
    this.showMiembroSuggestions.splice(index, 1);
  }

  get isAdmin(): boolean {
    if (isPlatformBrowser(this.platformId)) {
      const role = (localStorage.getItem('userRole') || '').toLowerCase();
      return ['admin', 'master', 'superadmin'].includes(role);
    }
    return false;
  }

  calcularSaldoPendienteCredito(credito: any): number {
    if (!credito) return 0;
    const saldoTotal = Number(credito.saldoTotal) || 0;
    const pagos = Array.isArray(credito.pagos) ? credito.pagos : [];
    const totalPagado = pagos.reduce((acc: number, p: any) => {
      return acc + (Number(p.montoPagado) || Number(p.montoSolidario) || 0);
    }, 0);
    const saldoCalculado = Math.max(0, saldoTotal - totalPagado);

    const saldoDoc = Number(credito.saldoPendiente);
    if (!isNaN(saldoDoc) && saldoDoc > 0) {
      return saldoDoc;
    }
    if (saldoCalculado > 0) {
      return saldoCalculado;
    }
    if (pagos.length === 0 && saldoTotal > 0) {
      return saldoTotal;
    }
    return 0;
  }

  getCreditoPrevioMiembro(miembroId: string): any {
    if (!miembroId || !this.creditosLocales || this.creditosLocales.length === 0) return null;
    const mIdStr = String(miembroId);
    const creditosMiembro = this.creditosLocales.filter(c => {
      const cId = c.miembro ? String(typeof c.miembro === 'object' ? (c.miembro._id || c.miembro) : c.miembro) : null;
      return cId && cId === mIdStr;
    });
    if (creditosMiembro.length === 0) return null;
    creditosMiembro.sort((a, b) => (b.ciclo || 0) - (a.ciclo || 0));

    // Buscar crédito que no esté liquidado
    const noLiquidado = creditosMiembro.find(c => c.estado !== 'Liquidado' && c.estado !== 'Cancelado');
    if (noLiquidado) return noLiquidado;

    // Si todos dicen Liquidado pero el más reciente aún tiene saldo real pendiente
    const masReciente = creditosMiembro[0];
    if (masReciente && this.calcularSaldoPendienteCredito(masReciente) > 0) {
      return masReciente;
    }
    return null;
  }

  abrirModalCancelarCreditoDesdeHoja(miembroId: string, nombreCompleto: string): void {
    const credito = this.getCreditoPrevioMiembro(miembroId);
    if (!credito?._id) {
      Swal.fire('Sin adeudo', 'Este integrante no tiene créditos activos con saldo pendiente por saldar.', 'info');
      return;
    }

    const saldo = this.calcularSaldoPendienteCredito(credito);

    Swal.fire({
      title: 'Cancelar Crédito por Justificación',
      html: `
        <div class="text-left text-sm space-y-3">
          <p class="text-slate-700">Vas a saldar a <strong class="text-emerald-700">$0.00</strong> el crédito previo de:<br><strong class="text-blue-700 text-base">${nombreCompleto}</strong></p>
          <div class="bg-amber-50 p-2.5 rounded-xl border border-amber-200">
            <p class="text-xs text-amber-800 font-bold uppercase tracking-wide">Saldo pendiente anterior a liquidar:</p>
            <p class="text-lg font-black text-red-600 font-mono">$${Number(saldo).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
          </div>
          
          <div class="mt-3">
            <label class="block text-xs font-bold text-slate-700 uppercase mb-1">Motivo de Justificación *</label>
            <select id="swal-motivo-hoja" class="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-blue-600 focus:bg-white focus:ring-2 focus:ring-blue-100">
              <option value="CANCELACION_REFILL">Cancelación por Refill</option>
              <option value="CAMBIO_CICLO">Cancelación por Cambio de Ciclo</option>
              <option value="OTRO">Otro ajuste justificado</option>
            </select>
          </div>

          <div class="mt-2">
            <label class="block text-xs font-bold text-slate-700 uppercase mb-1">Nota adicional (opcional)</label>
            <input id="swal-notas-hoja" type="text" placeholder="Ej. El saldo pendiente se incluyó en nuevo crédito..." class="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-sm outline-none focus:border-blue-600 focus:bg-white focus:ring-2 focus:ring-blue-100">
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
        const selectEl = document.getElementById('swal-motivo-hoja') as HTMLSelectElement;
        const inputEl = document.getElementById('swal-notas-hoja') as HTMLInputElement;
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

        this.grupoService.cancelarCreditoJustificado(credito._id, { motivo, justificacion, notas }).subscribe({
          next: () => {
            // Actualizar localmente el crédito
            credito.saldoPendiente = 0;
            credito.estado = 'Liquidado';
            credito.motivoCancelacion = motivo;
            credito.justificacionCancelacion = notas ? `${justificacion}: ${notas}` : justificacion;

            Swal.fire({
              icon: 'success',
              title: 'Crédito Anterior Saldado a $0',
              text: 'El crédito anterior ha sido cerrado en $0. Ya puedes continuar con el registro del nuevo crédito.',
              confirmButtonColor: '#2563eb'
            });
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

  guardarCambios() {
    if (this.hojaControlForm.valid) {
      const payload = { ...this.hojaControlForm.value };

      // Si no tiene grupoId pero la clave o nombre coincide con un grupo existente, asociarlo
      if (!payload.grupoId && payload.clave) {
        const claveBuscada = String(payload.clave).trim();
        const grupoPorClave = this.gruposLocales.find(g => String(g.clave).trim() === claveBuscada);
        if (grupoPorClave) {
          payload.grupoId = grupoPorClave._id;
        }
      }
      if (!payload.grupoId && payload.nombreGrupo) {
        const nombreBuscado = String(payload.nombreGrupo).trim().toLowerCase();
        const grupoPorNombre = this.gruposLocales.find(g => String(g.nombre).trim().toLowerCase() === nombreBuscado);
        if (grupoPorNombre) {
          payload.grupoId = grupoPorNombre._id;
        }
      }

      if (payload.fechaPrimerPago) {
        const diaDetectado = this.obtenerDiaSemanaDeFecha(payload.fechaPrimerPago);
        if (diaDetectado && (!payload.diaVisita || payload.diaVisita === 'Lunes')) {
          payload.diaVisita = diaDetectado;
        }
      }
      payload.diaPago = payload.diaVisita;

      Swal.fire({
        title: 'Guardando...',
        text: 'Por favor espera mientras verificamos y guardamos el grupo.',
        allowOutsideClick: false,
        didOpen: () => {
          Swal.showLoading();
        }
      });

      this.grupoService.crearGrupo(payload).subscribe({
        next: (response) => {
          const grupoIdGuardado = response?._id || response?.grupo?._id || payload.grupoId;
          const cicloGuardado = payload.cicloActual || 1;
          const asesorObj = this.asesores.find(a => String(a._id) === String(payload.asesor));
          const asesorNombre = asesorObj ? (asesorObj.nombre || asesorObj.username || '-') : '-';
          const fmtG = (n: number) => (Number(n) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          const integrantesArr = Array.isArray(payload.integrantes) ? payload.integrantes : [];
          const totalSolicitadoGrupo = integrantesArr.reduce((s: number, it: any) => s + (Number(it.montoSolicitado) || 0), 0);
          const totalPactadoGrupo = integrantesArr.reduce((s: number, it: any) => s + (Number(it.pagoPactado) || 0), 0);
          const filasIntegrantes = integrantesArr.map((it: any, idx: number) => `
            <tr style="border-bottom:1px solid #e2e8f0;">
              <td style="padding:5px 6px;">${idx + 1}. <strong>${it.nombre || ''} ${it.apellidos || ''}</strong></td>
              <td style="padding:5px 6px;text-align:center;">${it.tipoCredito || 'CC'}</td>
              <td style="padding:5px 6px;text-align:right;font-family:monospace;">$${fmtG(it.montoSolicitado)}</td>
              <td style="padding:5px 6px;text-align:center;">${it.tasaInteres ?? 0}%</td>
              <td style="padding:5px 6px;text-align:right;font-family:monospace;font-weight:700;color:#2563eb;">$${fmtG(it.pagoPactado)}</td>
              <td style="padding:5px 6px;text-align:right;font-family:monospace;">$${fmtG(it.st)}</td>
            </tr>
          `).join('');

          const previewHtml = `
            <div style="text-align:left;font-size:12px;color:#334155;line-height:1.5;margin-top:8px;">
              <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;margin-bottom:10px;display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                <div><strong>Grupo:</strong> ${payload.nombreGrupo || '-'} (${payload.clave || 'S/C'})</div>
                <div><strong>Asesor:</strong> ${asesorNombre}</div>
                <div><strong>Ciclo / Estado:</strong> Ciclo ${cicloGuardado} · ${payload.estadoGrupo || 'CC'}</div>
                <div><strong>Plazo:</strong> ${payload.plazoSemanas || 16} sem / ${payload.plazoMeses || 4} meses</div>
                <div><strong>Visita:</strong> ${payload.diaVisita || '-'} ${payload.horaVisita || ''}</div>
                <div><strong>1er Pago / Garantía:</strong> ${payload.fechaPrimerPago || '-'} · ${payload.porcentajeGarantia ?? 5}%</div>
              </div>
              <div style="max-height:210px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:8px;">
                <table style="width:100%;border-collapse:collapse;font-size:11px;">
                  <thead style="background:#f1f5f9;color:#475569;text-transform:uppercase;font-size:10px;">
                    <tr>
                      <th style="padding:6px;text-align:left;">Integrante</th>
                      <th style="padding:6px;text-align:center;">Tipo</th>
                      <th style="padding:6px;text-align:right;">Monto</th>
                      <th style="padding:6px;text-align:center;">Tasa</th>
                      <th style="padding:6px;text-align:right;">Pactado</th>
                      <th style="padding:6px;text-align:right;">Saldo Total</th>
                    </tr>
                  </thead>
                  <tbody>${filasIntegrantes}</tbody>
                </table>
              </div>
              <div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 2px;">
                <span>Integrantes: <strong>${integrantesArr.length}</strong></span>
                <span>Total Otorgado: <strong>$${fmtG(totalSolicitadoGrupo)}</strong></span>
                <span>Total Pactado: <strong style="color:#2563eb;">$${fmtG(totalPactadoGrupo)}</strong></span>
              </div>
            </div>
          `;

          if (response?.offline) {
            Swal.fire({
              icon: 'info',
              title: 'Guardado temporalmente',
              width: 680,
              html: `<p style="font-size:13px;color:#475569;margin-bottom:6px;">Se guardó localmente y se sincronizará al recuperar conexión.</p>${previewHtml}`,
              confirmButtonText: 'Aceptar',
              confirmButtonColor: '#3085d6'
            });
          } else {
            Swal.fire({
              icon: 'success',
              title: '¡Grupo Guardado!',
              width: 680,
              html: `<p style="font-size:13px;color:#475569;margin-bottom:6px;">Vista previa de los datos guardados en el servidor:</p>${previewHtml}`,
              confirmButtonText: 'Aceptar',
              confirmButtonColor: '#3085d6',
              showDenyButton: Boolean(grupoIdGuardado),
              denyButtonText: 'Ver Hoja',
              denyButtonColor: '#7c3aed'
            }).then((resModal) => {
              if (resModal.isDenied && grupoIdGuardado) {
                const estadoGrupoParam = payload.estadoGrupo ? `&estadoGrupo=${encodeURIComponent(payload.estadoGrupo)}` : '';
                const url = `${environment.apiUrl}/creditos/hoja-control/${grupoIdGuardado}/${cicloGuardado}?preview=true&llena=true&puedeDescargar=true${estadoGrupoParam}`;
                window.open(url, '_blank');
              }
            });
          }
          this.cargarGrupos(true);
          this.cargarMiembros(true);
          this.cargarCreditos(true);
          this.cancelar(); // Limpiar el formulario
        },
        error: (err) => {
          console.error('Error al guardar el grupo', err);
          Swal.fire({
            icon: 'error',
            title: 'Oops...',
            text: 'Hubo un error al intentar guardar. Revisa la consola.',
            confirmButtonColor: '#d33'
          });
        }
      });
    } else {
      this.hojaControlForm.markAllAsTouched();
      Swal.fire({
        icon: 'warning',
        title: 'Campos incompletos',
        text: 'Por favor, completa correctamente todos los campos obligatorios.',
        confirmButtonColor: '#f59e0b'
      });
      console.error('Formulario inválido:', this.hojaControlForm.value);
    }
  }

  /** Mapea el rol del backend (PRESIDENTA, TESORERA, SECRETARIA, INTEGRANTE) al valor del select del HTML */
  mapearCargo(rol: string | undefined): string {
    if (!rol) return '';
    const mapa: Record<string, string> = {
      'PRESIDENTA': 'presidenta',
      'SECRETARIA': 'secretaria',
      'TESORERA': 'tesorera',
      'INTEGRANTE': 'vocal'
    };
    return mapa[rol.toUpperCase()] ?? 'vocal';
  }

  cancelar() {
    this.hojaControlForm.reset({
      diaVisita: 'Lunes',
      cicloActual: 1,
      tasa: 0,
      plazoSemanas: 16,
      plazoMeses: 4,
      estadoGrupo: 'CC',
      porcentajeGarantia: 5
    });
    this.semanasDisponibles = [];
    this.semanaSeleccionada = '';
    this.integrantes.clear();
    this.addIntegrante();
  }

  get totalMontoSolicitado(): number {
    return this.integrantes.controls.reduce((sum, ctrl) => {
      return sum + (Number(ctrl.get('montoSolicitado')?.value) || 0);
    }, 0);
  }

  get totalPagoPactado(): number {
    return this.integrantes.controls.reduce((sum, ctrl) => {
      return sum + (Number(ctrl.get('pagoPactado')?.value) || 0);
    }, 0);
  }

  get totalGarantia(): number {
    const porcentaje = Number(this.hojaControlForm.get('porcentajeGarantia')?.value) || 0;
    return this.totalMontoSolicitado * (porcentaje / 100);
  }

  get totalST(): number {
    return this.integrantes.controls.reduce((sum, ctrl) => {
      const stVal = ctrl.get('st')?.value;
      if (stVal !== null && stVal !== undefined && stVal !== '') {
        return sum + Number(stVal);
      }
      const semanas = Number(this.hojaControlForm.get('plazoSemanas')?.value) || 0;
      const pagoPactado = Number(ctrl.get('pagoPactado')?.value) || 0;
      return sum + (pagoPactado * semanas);
    }, 0);
  }
}

