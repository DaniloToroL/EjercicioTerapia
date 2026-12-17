# Físico: comida, pasos y balance energético

La pestaña **Físico** del atleta registra lo que come, sus pasos y su peso, y estima el balance energético del día y la tendencia del peso.
El entrenador lo ve en la pestaña Físico de la ficha del atleta y por MCP con `ver_fisico`.

## Pantallas

- **Físico** (`/atleta/fisico`): balance del día, una tarjeta corta de Comida (kcal y macros), Pasos, Deporte, tendencia de 4 semanas y peso corporal. Las flechas de la cabecera cambian de día (`?fecha=AAAA-MM-DD`).
- **Comida** (`/atleta/fisico/comida`): se abre al tocar la tarjeta Comida. Totales del día (con proteína en g/kg si hay peso) y el registro por comida.
- Los pasos se corrigen con el lápiz o con doble toque sobre el número, en un modal.
- **Deporte**: lo que se hace fuera del programa (por ahora fútbol: pichanga o partido competitivo) con los minutos jugados. Al guardar, la app pregunta si se jugó con el reloj puesto. Si es así, los pasos que contó durante el partido (estimados en 80 por minuto, o los que marque el reloj) se restan de los pasos del día, porque el MET del deporte ya los incluye. El descuento nunca supera los pasos del día, así que da igual si los pasos llegan antes o después de registrar el partido.
- **Metas de nutrición**: kcal, proteína, carbohidratos y grasa por día de la semana, vigentes desde una fecha (por ejemplo, la pauta del nutricionista). Las define el atleta (botón Metas en Comida), el entrenador (pestaña Físico de la ficha) o el MCP (`definir_metas`). Rige la de fecha de inicio más reciente; las anteriores quedan para los días previos. Comida muestra lo consumido contra la meta y cuánto falta o se pasó.
- El balance se muestra neutro (consumo − gasto), sin rotular déficit o superávit: el mismo número puede ser buscado o no según el objetivo del atleta. La tendencia dice "Peso bajando / estable / subiendo".

## Qué es dato y qué es estimación

| Pieza | Método | Error conocido |
|---|---|---|
| Consumo | Gramos × valores por 100 g del alimento | El autorregistro subestima ~15 % en promedio; más en quien está a dieta |
| Gasto en reposo | Mifflin-St Jeor (peso, estatura, edad, sexo) | Dentro de ±10 % solo en el 43–82 % de las personas según la muestra |
| Pasos | Costo neto de caminar del ACSM: 0,5 kcal/kg/km; paso ≈ 0,415 × estatura | Depende del conteo del teléfono y del largo de paso real |
| Entrenamiento | Compendio de Actividades Físicas 2024: fuerza 3,5 MET (moderado) o 6 MET (RPE de la sesión ≥ 7), neto (MET − 1) × kg × horas | El MET es un promedio poblacional |
| Deporte | Compendio 2024: fútbol recreativo 7 MET (código 15610), competitivo 9,5 MET (15605); neto (MET − 1) × kg × horas. Se guarda el MET del momento | Promedio poblacional; un partido de 5 o de 11, o la posición, cambian mucho el gasto. Los pasos por minuto en fútbol varían por posición (≈ 80 delanteros y defensas, ≈ 99 volantes, ≈ 11 arqueros) |
| Digestión | 10 % de lo consumido | Varía con la proteína de la dieta |

Por eso el **balance diario es una referencia**. El veredicto viene de la **tendencia del peso**:

1. Regresión lineal del peso de las últimas 4 semanas (mínimo 3 pesajes en 10 días o más). Si la pendiente no supera 2 errores estándar o es menor a 0,1 kg/semana: "sin cambio claro".
2. Con 14 días o más de comida registrada (70 % de los días), el gasto real implícito es `consumo medio − pendiente × 7700 kcal/kg`.
3. La diferencia entre ese gasto real y el de las fórmulas se suma al gasto diario como "ajuste por tu tendencia". Absorbe tanto el error de las fórmulas como el subregistro de comida, así el balance diario queda coherente con lo que hace el peso.

7700 kcal/kg es la regla clásica; en las primeras semanas de un cambio de dieta parte del peso es agua y glucógeno, por eso la tendencia se mira en semanas, no días.

## Registro por MCP

`buscar_alimentos` devuelve un `ref` por alimento y `registrar_comida` anota los gramos de cada uno en una comida (desayuno, almuerzo, once, cena o colación). Sin `ref`, se da el nombre y los valores por 100 g. `eliminar_comida` borra por id. Así se le puede dictar la comida a un asistente conectado al MCP. `registrar_deporte` anota un deporte; `conReloj` es obligatorio (el asistente debe preguntarlo) y `pasosDelReloj` es opcional. `eliminar_deporte` lo borra.

## Fuentes de alimentos

- **Básicos**: 136 alimentos de USDA FoodData Central (SR Legacy, dominio público / CC0), traducidos, en `src/lib/nutrition/usda-basicos.json`.
- **Productos de marca**: Open Food Facts (ODbL), búsqueda en `search.openfoodfacts.org` y producto por código de barras. Son datos cargados por usuarios: si las calorías no calzan con 4·P + 4·C + 9·G por más de 35 %, se marca "revisar" y se pueden corregir los valores.
- Cada registro guarda los valores por 100 g del momento, para que no cambie si la fuente se corrige.

El escáner de cámara usa `BarcodeDetector`, que Safari de iPhone no trae: ahí se escribe el número del código.

## Pasos y peso desde el iPhone

Apple Salud no tiene API web. Un Atajo de iOS lee los pasos del día y el último peso registrado en Salud y hace `POST /api/salud` (o `/api/salud/pasos`, la ruta original) con `Authorization: Bearer <token>` y JSON:

| Campo | Qué es |
|---|---|
| `pasos` | Pasos del día; el último envío del día reemplaza al anterior |
| `fecha` | Día de los pasos (`AAAA-MM-DD`), por defecto hoy; hasta 30 días atrás |
| `peso` | Último peso de Salud; acepta coma decimal |
| `pesoFecha` | Día del pesaje (`AAAA-MM-DD` o fecha ISO con hora), obligatorio con `peso`, hasta 1 año atrás |
| `pesoUnidad` | `kg` (por defecto), `lb`, `g` o `st`; también se lee del texto del peso ("76,4 kg"). Sin unidad, un número entre 20.000 y 400.000 se toma como gramos |

El token se genera en la tarjeta Pasos y solo sirve para enviar estos datos.
El peso se guarda en el día del pesaje, no en el día en que corre el Atajo: si se mandara con la fecha de envío, un mismo pesaje aparecería como varios y aplanaría la tendencia.
Las balanzas que sincronizan con otra app (Huawei Health, Withings, Xiaomi) llegan a Salud si esa app tiene activado el envío a Apple Salud. Huawei Health en iPhone lo permite para el peso; el % de grasa normalmente no pasa.
Con el iPhone bloqueado iOS no deja leer Salud, por eso la automatización debe correr a una hora en que se usa el teléfono.
La suma de muestras de Atajos puede contar doble con iPhone + Apple Watch: se compara con la app Salud y, si es el caso, se filtra por fuente.
En Android no hay ruta web (Health Connect solo es accesible desde apps nativas): pasos y peso se ingresan a mano.

## Referencias

- Mifflin MD et al. A new predictive equation for resting energy expenditure in healthy individuals. Am J Clin Nutr 1990.
- Frankenfield D et al. Comparison of predictive equations for resting metabolic rate in healthy nonobese and obese adults: a systematic review. J Am Diet Assoc 2005.
- ACSM's Guidelines for Exercise Testing and Prescription: ecuaciones metabólicas de marcha.
- Herrmann SD et al. 2024 Adult Compendium of Physical Activities. J Sport Health Sci 2024.
- Pasos por minuto según posición en partidos de fútbol (podómetro, 20 partidos). Int J Exerc Sci Conf Proc. https://digitalcommons.wku.edu/ijesab/vol2/iss3/19
- Hall KD. What is the required energy deficit per unit weight loss? Int J Obes 2008.
- Ravelli MN, Schoeller DA. Traditional self-reported dietary instruments are prone to inaccuracies and new approaches are needed. Front Nutr 2020.
