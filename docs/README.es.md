# Silicon Numbers · 矽数

[English](../README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · **Español**

Silicon Numbers es un lienzo de cálculo para el navegador. Arrastra un resultado a otra operación para vincularlas.

**[Probar Silicon Numbers en el navegador →](https://berrywoo.github.io/SiliconNumbers/?lang=es)** · Sin iniciar sesión. En **Ejemplos** puedes abrir una copia nueva del presupuesto del viaje.

## Si viaja una persona menos, ¿por qué paga cada una 80 yuanes más?

Seis amigos planean un viaje de tres días con **800 yuanes por persona**. Uno cancela. Haz doble clic en el **6** de **Personas** y escribe **5**. Se actualizan las entradas, la comida, el total, el coste por persona y el saldo.

![Al pasar de 6 a 5 personas, el total baja de 4560 a 4200 yuanes. El coste por persona sube de 760 a 840 yuanes y supera el presupuesto en 40.](images/es/trip.gif)

| Presupuesto en yuanes | 6 personas | 5 personas | Cambio |
| --- | ---: | ---: | ---: |
| Total | 4560 | 4200 | −360 |
| Por persona | 760 | **840** | +80 |
| Saldo por persona | Sobran 40 | **Faltan 40** | −80 |

El grupo ahorra 360 yuanes en comida (80 × 3 días) y una entrada (120 yuanes). El alojamiento (750 × 2 noches) y la furgoneta (300 × 3 días) siguen costando **2400 yuanes**. Al repartirlos entre cinco, la parte de cada uno sube de 400 a 480 yuanes.

> **Al importar se reemplazan todos los lienzos guardados en este navegador para este sitio.** Expórtalos antes de continuar o usa otro perfil del navegador.

Abre los [tres lienzos de ejemplo](examples.es.json) y pulsa **Download raw file** en GitHub. En la aplicación, elige **Ajustes → Importar copia** y selecciona el archivo JSON. Verás primero el presupuesto del viaje.

## Inicio rápido

Necesitas Node.js 22 o posterior y un navegador compatible con IndexedDB. Ejecuta estos comandos en una terminal.

```bash
git clone https://github.com/BerryWoo/SiliconNumbers.git
cd SiliconNumbers
npm start
```

Abre [Silicon Numbers en tu equipo](http://127.0.0.1:4173/). La primera vez, la aplicación aparece en chino simplificado. **Pulsa el globo terráqueo de la parte superior y elige Español.** Los enlaces de la cabecera de esta guía solo cambian el idioma de la documentación.

Si ya tienes un ZIP, descomprímelo y abre una terminal en la carpeta principal. Ejecuta `npm start` si contiene `package.json` o `node start.mjs` si descargaste el paquete listo para usar. Ambos sirven una página estática local. Si el puerto está ocupado, usa `PORT=4174 npm start` o `PORT=4174 node start.mjs`. Al iniciar desde el código fuente se regenera `dist/web/`. Guarda los archivos personales en otra carpeta.

**Demo en el navegador.** Ejecuta `npm run build:pages` y publica `dist/pages/` como sitio estático. Al abrirlo por primera vez verás el presupuesto del viaje en el idioma del navegador. También hay ejemplos de acampada y de jardinería. **Ejemplos** crea una copia y conserva tu trabajo. Los datos se guardan en el navegador. La demo no incluye el cliente de IA ni el servidor.

### Prueba la aplicación sin importar archivos

1. En la primera fila de la demostración, haz doble clic en **96**, escribe **50** y pulsa Enter. El resultado cambia a **60** y se actualizan los dos repartos. Pulsa Ctrl+Z o Comando+Z para deshacer el cambio.
2. Elige **Nuevo lienzo**, haz clic en un espacio vacío y escribe `1000000000000+1`. Pulsa Enter y obtendrás `1000000000001`. En **Ajustes** puedes cambiar la unidad angular y el número máximo de decimales.
3. Arrastra un resultado a otra fila o haz clic con el botón derecho y elige **Enlazar a otra expresión**. Si se rompe un enlace, haz clic con el botón derecho para seleccionar otro origen.
4. Guarda una copia JSON con **Ajustes → Exportar todo**. Para guardar una imagen, elige **Compartir / Exportar → Guardar PNG**.

## ¿Cuánto cuesta la acampada por persona?

Abre **Acampada** en el archivo de ejemplo. Seis personas calculan 85 yuanes por persona para la comida, 480 yuanes en total para alquilar dos tiendas y 210 yuanes para el viaje de ida y vuelta. Haz clic en **1200** en la tercera fila. La línea muestra cómo la última fila usa el total y lo divide entre seis. Cada persona paga **200 yuanes**.

![Presupuesto de acampada. El total seleccionado de 1200 se enlaza con la última fila para repartirlo entre seis personas.](images/es/budget.png)

### ¿Cuánto se puede gastar en comida con un límite de 220 yuanes por persona?

Haz clic con el botón derecho en **85** en la primera fila. Elige **Deslizador**, marca **Solo enteros** y mueve el control hasta **105**.

| Abrir el deslizador | Probar con 105 yuanes por persona |
| --- | --- |
| ![Menú del número 85 con la opción Deslizador resaltada.](images/es/menu.png) | ![Deslizador en 105 con la opción Solo enteros activada.](images/es/slider.png) |

La comida pasa de 510 a 630 yuanes. El total sube a 1320 yuanes, justo **220 por persona**. Pulsa **Listo** para conservar el cambio o Esc para cancelarlo.

### ¿Qué área máxima se puede cercar con una valla de 40 metros?

Abre **Área del jardín**. El largo y el ancho del rectángulo deben sumar 20 m. Con 8 m de largo y 12 m de ancho, el área es de 96 m². Haz doble clic en el **8** de la segunda fila y cámbialo por **10**. El ancho también pasa a 10 m y el área alcanza su máximo de **100 m²**.

![Jardín en modo oscuro. El ancho se usa en el cálculo del área y la curva alcanza su máximo cuando el largo es de 10 metros.](images/es/area.png)

El ejemplo ya incluye la gráfica. Para crearla tú, haz clic con el botón derecho en el número con la etiqueta **Largo** y elige **Graficar**. Ajusta el eje horizontal de 0 a 20 y el vertical de 0 a 110. Para mover la gráfica, arrastra el título.

## Cambiar el idioma de la aplicación

El menú del globo terráqueo permite elegir **English, 简体中文, 繁體中文, 日本語, 한국어 o Español**. En pantallas estrechas solo se ve el icono. Al volver al mismo sitio en el mismo navegador, se conserva tu elección. Si desactivas el almacenamiento local, el idioma solo se mantiene mientras la página esté abierta.

En la captura, la interfaz muestra **Compartir / Exportar** y **Añadir nota**. El presupuesto se escribió en chino y conserva los nombres, las etiquetas y las notas originales. El cálculo sigue dando **200 yuanes por persona**.

![Interfaz en español sobre un presupuesto escrito en chino. El contenido y los resultados se conservan.](images/spanish.png)

- Importar una copia no cambia el idioma. Los nombres automáticos de los lienzos nuevos siguen el idioma de la interfaz. Los nombres personalizados o guardados con versiones anteriores se conservan.
- Usa siempre el punto como separador decimal en las expresiones, por ejemplo `12.5×2`. Las referencias y las reglas de cálculo son las mismas en los seis idiomas.
- Si activas la IA, la aplicación pide al modelo que use el idioma de la interfaz para crear etiquetas, responder y pedir aclaraciones. Puedes indicar otro idioma en tu mensaje. Al cambiar de idioma no se vuelven a enviar ni se traducen las conversaciones anteriores.

## Servicio de IA opcional

Detén la vista previa si usa el mismo puerto. Si trabajas con el código fuente, ejecuta primero `npm run build`. El paquete listo para usar ya incluye la compilación. Inicia Nginx y Node con Docker Compose.

```bash
docker compose config --quiet
docker compose up -d
```

Abre la misma dirección local. En **Ajustes → Ajustes de IA**, introduce la URL de un servicio compatible con Chat Completions o Responses, el modelo y la clave de API. Usa **Probar conexión** y **Guardar ajustes**. Puedes calcular localmente sin configurar la IA.

- **Revisa el contenido antes de enviarlo.** Los lienzos se guardan en tu navegador. Una solicitud de IA envía al proveedor configurado el nombre del lienzo activo, los ajustes de cálculo, las expresiones, las etiquetas, la selección y la conversación pertinente. La página conserva hasta 20 intercambios en memoria. Cambiar de lienzo interrumpe la generación.
- Revisa la vista previa antes de aplicar los cambios. Puedes deshacerlos. Si cambias la unidad angular, la precisión o el contenido, pide otra vista previa. El navegador realiza hasta tres intentos en un máximo total de 110 segundos. Si la solicitud es demasiado grande, omite primero los intercambios completos más antiguos.
- El despliegue está pensado para uso personal. Por defecto, solo escucha en la interfaz de bucle local. Los visitantes comparten la configuración y no hay gestión de cuentas integrada. Limita el acceso si compartes el servicio. Mantén las claves, los lienzos personales y los registros fuera de los archivos públicos.
- Detén los servicios con `docker compose down`. La configuración se guarda en `/secrets/accounts.json` dentro del volumen `xishu-config`. Eliminar el volumen borra esos ajustes. Si ejecutas el servidor por separado, puedes indicar en `XISHU_CONFIG` la ruta de un archivo en una carpeta con permiso de escritura.
- Para el alojamiento estático, publica toda la carpeta `dist/web/` o `web/` del paquete listo para usar. `release.json` contiene la versión y las sumas de comprobación. La API usa la ruta `/api/` del mismo origen.

## Migración y recuperación

- Antes de actualizar, exporta una copia desde la dirección original y cierra las otras pestañas de la versión anterior. Vuelve a abrir el sitio en el mismo navegador con el mismo protocolo, nombre de host y puerto. Cambiar uno de ellos cambia el almacenamiento. Para trasladar los datos a otro dispositivo, usa JSON.
- La primera vez se migran los datos de `youshu-workspaces-v2` o `youshu-state-v1` a `xishu-documents`. La aplicación comprueba la escritura dentro de la transacción, conserva el original y avisa si corrige el número de decimales de una versión anterior. Si el espacio de trabajo supera los límites, lo conserva completo y permite exportar los lienzos por separado.
- Seleccionar o desplazarse por el lienzo no guarda cambios. Puedes editar lienzos distintos en varias pestañas. Si hay un conflicto, pulsa **Exportar copia de esta pestaña** antes de **Cargar última versión**. Guarda la última versión por separado y compáralas. La aplicación no combina automáticamente cambios en el mismo lienzo.
- Si ves **Sin guardar**, descarga primero una copia. Para conservar datos dañados, usa **Descargar original**. Libera espacio y vuelve a intentarlo o importa una copia válida en otro navegador. Conserva los datos del sitio hasta que completes la exportación.
- Cada importación conserva un punto de restauración del estado anterior. Cada lienzo admite hasta 60 pasos para deshacer y el historial se borra al recargar. Borrar los datos del sitio elimina también el punto de restauración. Guarda copias periódicas en otro lugar.
- Antes de volver a una versión anterior, exporta un JSON actualizado en formato `youshu-workspace` versión 1. Conserva los archivos estáticos nuevos y los datos del navegador. La versión anterior puede mostrar los datos de la migración inicial. Divide los lienzos que superen los límites en la versión nueva antes de importar y verificar la copia en la antigua. Si detectas cambios hechos con la versión antigua al actualizar de nuevo, exporta ambas copias y compáralas.

## Reglas de cálculo

El motor usa Number de JavaScript. Puedes fijar el máximo de decimales visibles entre 0 y 12. Los enlaces y las gráficas usan el valor sin redondear. Por ejemplo, `96+20%=115.2`, `-2^2=4` y `2^3^2=512`. El factorial admite enteros de 0 a 170. Los paréntesis vacíos, los resultados intermedios no válidos, las referencias circulares y los valores fuera del rango real admitido generan un error. Para cálculos que requieran precisión arbitraria o decimales de punto fijo, verifica el resultado con una herramienta adecuada.

## Pruebas y desarrollo

Estos pasos se aplican al código fuente. El enlace **Código** de la parte superior permite descargar el código de la versión en uso. El paquete listo para usar también lo incluye en `web/source.zip`.

```bash
npm test
npm run build
python3 -m venv .venv
. .venv/bin/activate
python -m pip install playwright
python -m playwright install chromium
python tests/browser.py
```

Las pruebas de navegador usan Python 3.10 o posterior, Playwright, Chromium, lienzos de prueba y API simuladas. Para usar un Chromium instalado, indica la ruta del ejecutable en `XISHU_CHROME`. Ejecuta `python tests/browser.py review performance` para comprobar recuperación, edición simultánea, IA y rendimiento. Con `python tests/browser.py i18n release` se comprueban los idiomas, las pantallas estrechas, los ejemplos y la descarga del código. `XISHU_BENCH_GATE=1` activa los límites del equipo de referencia, con 50 ms de mediana al alternar el tema con 200 filas y 16 ms en el percentil 95 de ejecución y diseño durante 100 fotogramas de arrastre.

| Archivo | Función |
| --- | --- |
| `web/i18n.js`, `web/messages.js` | Selección del idioma, texto original en chino simplificado y cinco traducciones |
| `web/core.js` | Evaluación, índice de referencias, caché, formato y muestreo de curvas |
| `web/model.js`, `web/storage.js` | Validación, migración, transacciones por lienzo y detección de conflictos |
| `web/plans.js` | Validación y vista previa de cambios de IA sobre una copia |
| `web/app.js` | Interacción, historial, exportación y panel de IA |
| `ai/server.js` | Conexión opcional con los modelos y configuración |
| `tests/`, `ai/server.test.cjs` | Pruebas de regresión del cálculo, el navegador y el servidor |

### Crear los paquetes de distribución

Ejecuta `npm run release` para generar el ZIP del código fuente, el ZIP listo para usar y `SHA256SUMS.txt` en `dist/`. Actualiza `scripts/source-files.json` al añadir módulos, dependencias, documentación o archivos necesarios para compilar. Verifica que el código corresponda a la versión desplegada. Excluye las configuraciones privadas, las claves de API y los lienzos personales.

## Licencia

Copyright (c) 2026 Xishu Contributors

Desde la versión 0.2.1, la aplicación web y el servidor opcional de IA se distribuyen bajo la [Licencia Pública General Affero de GNU, versión 3](../LICENSE) (`AGPL-3.0-only`), sin garantía. Si modificas el programa y permites que los usuarios interactúen con él a través de una red, ofrece de forma visible a todos esos usuarios acceso gratuito al código fuente correspondiente. Mantén actualizado el enlace al código de la versión en uso. Consulta la sección 13 de la licencia.

La exportación de imágenes usa html2canvas 1.4.1. Sus componentes conservan sus licencias y avisos de autoría originales. Consulta los [avisos de terceros](../THIRD_PARTY_NOTICES.md).

---

[English](../README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · **Español**
