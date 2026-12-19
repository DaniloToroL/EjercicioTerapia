# Carga sugerida por RPE (autorregulación)

La app calcula sola cuánto peso usar en la próxima sesión de cada ejercicio con carga, a partir del último RPE registrado. Código: `src/lib/autoregulation.ts` (cálculo) y `src/lib/load-suggestions.ts` (historial y próximas sesiones).

## Dónde se ve

- **Atleta, en la sesión:** bajo cada ejercicio aparece "Según tu RPE: X kg", con la serie de referencia. Si el entrenador no puso kg, esa carga ya viene en la tabla. Si puso otra, el botón "Usar" la reemplaza en las series que faltan.
- **Detalle, manteniendo presionado:** en la sesión y en la vista previa, mantener presionada la línea "Según tu RPE" o la de la última vez (⟲) abre un modal con lo registrado la última vez, serie por serie y con su RPE, y el cálculo paso a paso: serie de referencia (y por qué es de otro día si la última vez no tiene RPE), repeticiones en reserva, 1RM estimado, objetivo de hoy, tope y redondeo, confianza y qué hace "Usar". Componente: `src/components/athlete/load-detail-dialog.tsx`.
- **Entrenador, ficha del atleta, pestaña "Cargas por RPE":** próximas 8 sesiones con lo planificado, el último registro y la carga sugerida, con la diferencia contra el plan.
- **Constructor:** una celda de kg vacía en un ejercicio con carga externa muestra "auto". El atleta recibe la carga calculada.

## Método

1. **RPE basado en repeticiones en reserva (RIR):** RPE 10 = 0 repeticiones en reserva, 9 = 1, 8 = 2, y así hasta RPE 5 (4 a 6 en reserva). Bajo 5 la escala no describe repeticiones en reserva, así que se trata como 5 (estimación conservadora). Fuentes: Zourdos 2016; Helms 2016.
2. **Repeticiones hasta el fallo** de la serie de referencia = reps hechas + (10 − RPE).
3. **1RM estimado** con la ecuación de Epley sobre esas repeticiones: `kg × (1 + repsAlFallo / 30)`. Es la misma fórmula del 1RM estimado de la pestaña Progreso.
4. **Carga para la próxima sesión:** `1RM / (1 + (reps objetivo + (10 − RPE objetivo)) / 30)`. Fórmula combinada:

   ```
   kg siguiente = kg × (30 + reps + 10 − RPE) / (30 + reps objetivo + 10 − RPE objetivo)
   ```

   Con esta fórmula, cada punto de RPE equivale a cerca de 3% de la carga en series de 1 a 5 reps, y cerca de 2,5% en series de 8 a 10.
5. **Tope de progresión:** el ajuste por esfuerzo (cambio de RPE con las mismas reps) se limita a +10% en sentadilla, bisagra y zancada, a +5% en el resto, y a −10%. Sigue la recomendación del ACSM de subir 2 a 10% la carga cuando se superan las reps objetivo, con el extremo bajo para grupos musculares pequeños. El cambio por otro esquema de reps (de 8 a 6, por ejemplo) no se limita. Si el tope queda por debajo del incremento más chico disponible (5% de 20 kg es 1 kg y los discos van de 2,5) y el RPE pide subir o bajar, se usa un incremento.
6. **Redondeo:** a 2,5 kg si la carga de referencia es múltiplo de 2,5 (barra y discos). Si no lo es (mancuernas de 26 kg, máquinas de 54 kg), se redondea a 1 kg.
7. **Peso corporal:** en dominadas o fondos lastrados se calcula sobre la masa total (peso corporal + lastre) y se devuelve el lastre. Requiere el peso corporal en la ficha del atleta.

### Qué serie se usa de referencia

La sesión más reciente del ejercicio que tenga RPE registrado, anterior a la sesión que se calcula. El RPE se anota una vez por ejercicio y describe la serie más exigente, así que se toma la serie con mayor 1RM estimado. Si ese día el ejercicio se hizo dos veces (por ejemplo una serie pesada de 1 rep y series de respaldo de 6), se usa la más parecida en reps a lo que viene.

### RPE objetivo

Es el RPE objetivo que el entrenador pone en la fila del ejercicio. Si no hay, se usa **RPE 8** (2 en reserva), el valor central de los estudios de fuerza citados. En una descarga o consolidación conviene poner el objetivo explícito (por ejemplo 6 o 7).

### Confianza

- **Alta:** 10 reps o menos y RPE 7 o más.
- **Media:** entre 11 y 12 reps, o RPE entre 6 y 7.
- **Baja** (se muestra como "aproximado"): más de 12 reps o RPE menor que 6. Epley y la percepción de reps en reserva pierden precisión con series largas (LeSuer 1997; Halperin 2022).

## Límites conocidos

- **No supone que te hiciste más fuerte.** La carga sube solo si el RPE baja. Si repites RPE 8, la carga se mantiene: es la lógica de la autorregulación por RPE (Helms 2018; Graham y Cleather 2021).
- **Las personas suelen subestimar las reps que les quedan,** en promedio cerca de 1 rep (Halperin 2022). Eso infla el RPE y hace que la sugerencia sea algo conservadora. El RPE es más preciso cerca del fallo y en series cortas.
- **Sin RPE registrado no hay cálculo.** Anotar el RPE de cada ejercicio es lo que hace funcionar el sistema.
- **Mancuernas en pares:** si la carga se anota como total (2 × 27,5 = 55), el redondeo puede dar un peso que no existe por mancuerna. Elegir el par más cercano.
- **No reemplaza el criterio clínico:** dolor, técnica o una regeneración baja en el check-in pueden justificar bajar la carga.

## Evidencia

- **Validez de la escala RPE/RIR:** el RPE basado en reps en reserva se relaciona de forma inversa y fuerte con la velocidad de la barra y con el %1RM, en sentadilla, banca y peso muerto (Zourdos 2016; Helms 2017).
- **Resultados:** cargar por RPE fue igual o algo mejor que cargar por %1RM fijo.
  - Helms 2018: 8 semanas en hombres entrenados; ventaja pequeña en 1RM para el grupo RPE.
  - Graham y Cleather 2021: 12 semanas de sentadilla; +10,8% contra +7,1% en back squat.
  - Zhang 2021 (metaanálisis): la autorregulación supera a la carga fija en fuerza máxima, ES = 0,64.
  - Hickmott 2022 (metaanálisis): resultados similares entre ambas formas de cargar.

## Fuentes

1. Zourdos MC et al. Novel resistance training-specific rating of perceived exertion scale measuring repetitions in reserve. J Strength Cond Res. 2016;30(1):267-275. [AUT repository](https://openrepository.aut.ac.nz/items/efef3b25-6701-4fb5-bb82-55fcd2a26027/full)
2. Helms ER, Cronin J, Storey A, Zourdos MC. Application of the repetitions in reserve-based rating of perceived exertion scale for resistance training. Strength Cond J. 2016;38(4):42-49. [ECU repository](https://ro.ecu.edu.au/ecuworkspost2013/2114)
3. Helms ER et al. RPE and velocity relationships for the back squat, bench press, and deadlift in powerlifters. J Strength Cond Res. 2017;31(2):292-297. [PubMed](https://pubmed.ncbi.nlm.nih.gov/27243918/)
4. Helms ER et al. RPE vs. percentage 1RM loading in periodized programs matched for sets and repetitions. Front Physiol. 2018;9:247. [PubMed](https://pubmed.ncbi.nlm.nih.gov/29628895/), [texto completo](https://www.frontiersin.org/articles/10.3389/fphys.2018.00247/text)
5. Graham T, Cleather DJ. Autoregulation by "repetitions in reserve" leads to greater improvements in strength over a 12-week training program than fixed loading. J Strength Cond Res. 2021;35(9):2451-2456. [St Mary's repository](https://research.stmarys.ac.uk/id/eprint/3067)
6. Zhang X et al. Auto-regulation method vs. fixed-loading method in maximum strength training for athletes: a systematic review and meta-analysis. Front Physiol. 2021;12:651112. [PMC](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7994759/)
7. Hickmott LM et al. The effect of load and volume autoregulation on muscular strength and hypertrophy: a systematic review and meta-analysis. Sports Med Open. 2022;8:9. [PMC](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8762534/)
8. Larsen S, Kristiansen E, van den Tillaar R. Effects of subjective and objective autoregulation methods for intensity and volume on enhancing maximal strength during resistance-training interventions: a systematic review. PeerJ. 2021;9:e10663. [PeerJ](https://www.peerj.com/articles/10663)
9. Halperin I et al. Accuracy in predicting repetitions to task failure in resistance exercise: a scoping review and exploratory meta-analysis. Sports Med. 2022;52(2):377-390. [PubMed](https://pubmed.ncbi.nlm.nih.gov/34542869/)
10. LeSuer DA et al. The accuracy of prediction equations for estimating 1-RM performance in the bench press, squat, and deadlift. J Strength Cond Res. 1997;11(4):211-213.
11. American College of Sports Medicine. Progression models in resistance training for healthy adults. Med Sci Sports Exerc. 2009;41(3):687-708. [PubMed](https://pubmed.ncbi.nlm.nih.gov/19204579/)
