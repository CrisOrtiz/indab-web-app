# Changelog

The INDAB web app's versions, by milestone. The app shows the version in the footer and the
milestones on `/changelog` (data in `src/app/core/version/version.ts`, summaries in
`src/app/core/i18n/messages/*.ts` under `changelog.items`).

- **v0.x**: the build-up phases, before anyone used the site.
- **v1.x**: from the first generation of real students (PR #63, 2026-11-03).
- A new milestone bumps the minor version (`npm run version:bump -- minor --pr <n>`); every other
  merged PR bumps the patch (`npm run version:bump -- patch --pr <n> --note "<what changed>"`).
- The "Releases" workflow runs on every push to main: the current version gets its git tag and
  GitHub release `vX.Y.Z` (marked latest), and each closed milestone `vX.Y.0` on the merge commit
  of its last PR; every PR has a `vX.Y` label.

## v1.6 · Real-time server (2026-12-29, #261–)

Real-time prices and seconds candles in Operar from INDAB's own server.

<!-- version:bump inserts patch lines below -->
- v1.6.23 (#287, 2027-01-01): Operar shows the market closed on year-end holidays and 'no quotes' when the price stands still
- v1.6.22 (#284, 2027-01-01): Market shows closed through holidays in Operar and live practice
- v1.6.21 (#282, 2026-12-29): Fondeos: choose which accounts the live total card shows
- v1.6.20 (#281, 2026-12-29): Prueba de la app instalada más estable (espera a que guarde la página)
- v1.6.19 (#280, 2026-12-29): Animación de fechas más vistosa: escena propia por fecha, saludo en letras doradas con "te desea INDAB", luces con banderas en el encabezado y el menú, y botón de la animación en el menú lateral
- v1.6.18 (#279, 2026-12-29): Operar: en pantallas grandes el aviso Tiempo real vuelve a mostrar el texto
- v1.6.17 (#278, 2026-12-29): Operar: el aviso Tiempo real ahora es un punto pequeño con explicación al tocarlo
- v1.6.16 (#276, 2026-12-29): Temas de temporada: fechas festivas y cumpleaños en el logo de carga, guirnalda en Fondeos, animación en el header y avisos a medianoche con un dato curioso
- v1.6.15 (#277, 2026-12-29): Las versiones se publican solas en GitHub (Releases) con cada cambio
- v1.6.14 (#275, 2026-12-29): Operar full screen: the real-time badge no longer hides the exit button on phones
- v1.6.13 (#274, 2026-12-29): Volver al gráfico: la lista suma tus otras cuentas de Operar, agrupadas por cuenta
- v1.6.12 (#273, 2026-12-29): Fondeos en tiempo real (solo superadmin) y lista de Volver al gráfico con varias operaciones
- v1.6.11 (#272, 2026-12-29): Fondeos: sin scroll extra en el reparto y 5/10/15/30 días por página
- v1.6.10 (#271, 2026-12-29): Términos y privacidad actualizados: consentimiento del INDAB Bot, servidor en tiempo real y ley boliviana
- v1.6.9 (#270, 2026-12-29): Los errores de ingreso desconocidos quedan registrados en Errores de la app
- v1.6.8 (#269, 2026-12-29): Operar: elegir cómo se marcan las operaciones cerradas (flechas, montos, línea, dibujo long/short, solo ganadoras/perdedoras)
- v1.6.7 (#268, 2026-12-29): Velas en tiempo real con interruptor, abiertas a todos en Operar
- v1.6.6 (#267, 2026-12-29): Arreglo urgente: el inicio de sesión vuelve a funcionar (el service worker ya no usa la CSP estricta de las páginas)
- v1.6.5 (#266, 2026-12-29): INDAB Bot: one bot per person, opened by the bot flag
- v1.6.4 (#265, 2026-12-29): Operar: velas de 1 segundo en tiempo real (solo superadmin)
- v1.6.3 (#264, 2026-12-29): INDAB Bot conectado al servidor en tiempo real y estado del servidor y del bot en superadmin
- v1.6.2 (#263, 2026-12-29): Operar: conectar el servidor de tiempo real (solo superadmin)
- v1.6.1 (#262, 2026-12-29): INDAB Bot (solo superadmin): motor de copia, reglas y pantalla /tools/bot
- v1.6.0 (#261, 2026-12-29): Operar: velas en tiempo real y de segundos desde un servidor propio (solo superadmin)

## v1.5 · Trading tool (2026-12-09, #109–#260)

Trade your own cTrader account from INDAB, and the superadmin role.

- v1.5.127 (#260, 2026-12-29): Operar: temporalidades 2m, 4m, 10m y 12h y menú agrupado
- v1.5.126 (#259, 2026-12-28): Dependencias: Angular 22.3.4, firebase 13.5.1, Playwright 1.66.1, prettier 3.10.3 y functions al día
- v1.5.125 (#258, 2026-12-28): La meta del mes se marca como alcanzada en el gráfico Evolución del saldo
- v1.5.124 (#257, 2026-12-28): Operar: sin saltos entre velas al volver a la app
- v1.5.123 (#256, 2026-12-28): Prueba de Días registrados: espera el ingreso antes de abrir la cuenta
- v1.5.122 (#255, 2026-12-28): Días registrados: filtro, una semana por página y notas que se abren desde tres líneas; el gráfico del saldo muestra el saldo inicial a la izquierda
- v1.5.121 (#180, 2026-12-28): Seguridad: la CSP estricta ahora bloquea scripts y conexiones no permitidos
- v1.5.120 (#254, 2026-12-28): Share picture as amount, percent or both; share button on top on phones
- v1.5.119 (#253, 2026-12-26): El colchón cubre a tus inversores pero ya no suma a tu meta del mes, que se mide sobre el saldo con que empieza el mes.
- v1.5.118 (#252, 2026-12-26): Fondeos: el colchón que no retiras pasa al mes siguiente y cuenta para tu meta, y lo que no le pagas a un inversor se suma a su capital
- v1.5.117 (#251, 2026-12-23): El cursor del gráfico sigue el punto exacto; en Apariencia se puede pegar a la vela
- v1.5.116 (#250, 2026-12-23): Los centavos que acredita el bróker salen como Ajuste del bróker, con la nota que escribió en cTrader
- v1.5.115 (#227, 2026-12-23): La etiqueta de la orden ya no tapa el contador de la vela
- v1.5.114 (#249, 2026-12-22): Share a closed trade's picture from Operar's history
- v1.5.113 (#248, 2026-12-22): Fondeos: los montos de la meta y el piso se ven nítidos en el gráfico
- v1.5.112 (#245, 2026-12-22): Operar: el historial muestra bruto, comisión y swap de cTrader, y neto
- v1.5.111 (#246, 2026-12-22): Las etiquetas de SL/TP y de la entrada pueden mostrar monto, %, o ambos con uno más chico
- v1.5.110 (#244, 2026-12-22): Fondeos vuelve a hacer scroll al salir de la pantalla completa de Operar
- v1.5.109 (#243, 2026-12-22): Fondeos: el saldo actual en verde a la derecha del gráfico
- v1.5.108 (#242, 2026-12-21): TP parciales: el % ya no se corta y el formulario no tiene scroll horizontal
- v1.5.107 (#241, 2026-12-21): Operar: cada operación abierta lleva una esquina de color en su entrada, sus TP y su SL
- v1.5.105 (#240, 2026-12-21): TP parciales en Operar: hasta 4 TP por orden, cada uno cierra su parte en cTrader
- v1.5.104 (#239, 2026-12-21): Al cambiar de símbolo o temporalidad, el gráfico ya no mezcla velas del anterior y muestra que está cargando
- v1.5.103 (#237, 2026-12-20): Lotaje editable en órdenes pendientes desde su etiqueta
- v1.5.102 (#236, 2026-12-18): Panel del mentor: el número de prácticas y el P/L de cada estudiante cargan otra vez
- v1.5.101 (#235, 2026-12-17): El pie de página dice «INDAB & crisortizdev» en todos los idiomas
- v1.5.100 (#234, 2026-12-17): La estrella de favoritos de Indicadores pasa a la derecha, entre el check y la tuerca
- v1.5.99 (#233, 2026-12-17): La nota de la alerta se ve en un tooltip al tocar su etiqueta, que queda corta
- v1.5.98 (#232, 2026-12-17): La app instalada vuelve a abrirse en la última página donde se dejó
- v1.5.97 (#231, 2026-12-17): Al navegar, la carga ya no se queda pegada: si una lectura no responde se reintenta y la página ofrece Reintentar
- v1.5.96 (#230, 2026-12-17): Plantillas de dibujos: guarda varios estilos del mismo dibujo, aplícalos y elige uno para los dibujos nuevos
- v1.5.95 (#229, 2026-12-17): Dibujos de líneas: el texto va sobre la línea, o arriba o abajo de ella
- v1.5.94 (#228, 2026-12-17): El gráfico permite colorear o no las zonas de TP y SL de la orden
- v1.5.93 (#226, 2026-12-16): Pantalla completa sin la × de la esquina
- v1.5.92 (#223, 2026-12-16): PRISM: panel compacto arriba a la derecha en pantallas pequeñas
- v1.5.91 (#225, 2026-12-16): Restablecer en los ajustes de dibujos e indicadores pide confirmación
- v1.5.90 (#224, 2026-12-16): Operar: Comprar, Vender y el lotaje del gráfico solo se muestran con Un toque activo, y entonces abren la operación sin preguntar, igual que el botón Comprar o Vender de la etiqueta de una orden armada en el gráfico
- v1.5.89 (#220, 2026-12-16): Indicador SMC Estructuras y FVG, como el de TradingView: BOS, CHoCH, la estructura actual con sus niveles de Fibonacci y los FVG abiertos. Las líneas de los indicadores pueden ser sólidas, discontinuas o punteadas.
- v1.5.88 (#217, 2026-12-16): Sin zoom involuntario de la página en iPhone, iPad y Android
- v1.5.87 (#222, 2026-12-16): Operar ya no se pone sin conexión cuando el servidor frena lecturas muy seguidas
- v1.5.86 (#221, 2026-12-16): Indicador PRISM: trailing por volatilidad con señales calificadas, TP/SL y panel
- v1.5.85 (#215, 2026-12-16): Dibujos: valores a un lado u ocultos (Fibonacci, Gann, posiciones, rango), bloqueo, barra del dibujo arrastrable y estilos que se guardan para los siguientes; indicadores: mostrar u ocultar su valor en la escala
- v1.5.84 (#216, 2026-12-16): Fixed Range Volume Profile (FRVP): TradingView's inputs and style, closer volume from lower-timeframe bars, found by its English names
- v1.5.83 (#214, 2026-12-16): Panel de orden plegable en PC (Operar)
- v1.5.82 (#213, 2026-12-16): Candle countdown just left of the current price, sized to its text
- v1.5.81 (#212, 2026-12-16): Time left on the current candle under the last price in Operar, hideable from the gear
- v1.5.80 (#211, 2026-12-16): Editar la posición u orden al tocar su lotaje en el gráfico
- v1.5.79 (#209, 2026-12-16): Operar y Fondeos a un toque, con el gráfico guardado al volver
- v1.5.78 (#210, 2026-12-16): Operar con un toque: más aire al switch y etiqueta Cuenta real en amarillo
- v1.5.77 (#207, 2026-12-16): Bordes en los cuerpos de las velas, con su color alcista y bajista en la apariencia del gráfico
- v1.5.76 (#208, 2026-12-16): Operar con un toque: Vender y Comprar del gráfico sin confirmar en cuenta real, SL/TP sin ✓ y etiqueta Cuenta real
- v1.5.75 (#206, 2026-12-16): Fondeos conectados: el panel lateral solo muestra el día, se edita en la ventana del día y el gráfico muestra los valores de sus líneas.
- v1.5.74 (#205, 2026-12-16): Switches al estilo del iOS nuevo: verdes al encender, bien en tema claro y oscuro
- v1.5.73 (#202, 2026-12-16): Configuración de dibujos: engranaje con color, líneas, fondo, niveles y precios; restablecer; traer al frente, subir, bajar y enviar al fondo
- v1.5.72 (#204, 2026-12-16): Fondeos: en cuentas conectadas el saldo de cierre viene de cTrader y no se edita; al tocar un día se abre su detalle con operaciones, depósitos y retiros para categorizarlos.
- v1.5.71 (#203, 2026-12-16): Accesibilidad: Esc en pantalla completa cierra primero la ventana de encima, el foco vuelve al cerrar las ventanas del gráfico y Comprar/Vender tienen más contraste
- v1.5.70 (#201, 2026-12-15): Tooltips completos sobre la página, explicaciones en el apartado de IA y botones de riesgo separados
- v1.5.69 (#200, 2026-12-15): Alertas del gráfico: color en Apariencia, arrastrar y borrar desde el gráfico, crear con un botón y editar precio y nota en la lista
- v1.5.68 (#199, 2026-12-15): Fondeos: en las cuentas conectadas, los depósitos y retiros vienen de cTrader y solo se elige su categoría; la apertura de la cuenta ya no cuenta como depósito.
- v1.5.67 (#198, 2026-12-15): Fondeos: ordena las cuentas arrastrando; menú de la meta con scroll
- v1.5.66 (#196, 2026-12-15): Guía de instalación: menú de tres rayas en iPhone, «Ver más» en iPad, Compartir en Mac y paso de notificaciones
- v1.5.65 (#197, 2026-12-15): cTrader: el dominio firebaseapp.com pasa a web.app para que cTrader acepte la conexión
- v1.5.64 (#192, 2026-12-15): Indicadores con su nombre en el gráfico (se puede ocultar en su configuración), y nuevos ADX/DMI y Premium/Discount con OTE
- v1.5.63 (#195, 2026-12-15): Fondeos: elige qué cuentas suma la meta del mes (menú de tres puntos)
- v1.5.62 (#194, 2026-12-15): Instalar app desde el menú del perfil en iPad, tablets, Windows y Mac
- v1.5.61 (#191, 2026-12-15): Aviso para activar notificaciones en Operar y Fondeo; mentores y admin ven también los avisos de estudiante
- v1.5.60 (#193, 2026-12-15): Términos: cláusula de propiedad intelectual
- v1.5.59 (#190, 2026-12-15): Operar: temporalidades 3m, 30m, 1 semana, 1 mes y Todo
- v1.5.58 (#189, 2026-12-15): Notificaciones push, alertas de precio en Operar y casillas de notificaciones
- v1.5.57 (#188, 2026-12-15): Operar: el gráfico sigue en pantalla completa al salir y volver a entrar enseguida; prueba de Operar estable
- v1.5.56 (#187, 2026-12-15): Operar: cuentas reales para todos los que tienen la herramienta
- v1.5.55 (#186, 2026-12-15): Textos legales y aceptación al entrar
- v1.5.54 (#185, 2026-12-15): Fondeos: equity en vivo con posiciones abiertas en el riesgo, con un interruptor para apagarlo
- v1.5.53 (#184, 2026-12-15): Fondeos: resumen del día con el ojito del calendario
- v1.5.52 (#183, 2026-12-15): IA del gráfico: al tocar un dibujo en la lista de sugerencias, el gráfico lo resalta y se mueve hasta él.
- v1.5.51 (#182, 2026-12-15): IA del gráfico: dos modelos más de Groq, una imagen pequeña del gráfico para ver las formas, cada botón manda solo sus datos, no repite dibujos que ya tienes y los dibujos llevan etiqueta (se cambia o se quita desde su barra) que la IA lee.
- v1.5.50 (#181, 2026-12-15): La IA del gráfico encuentra patrones chartistas, SMC (AMD, order blocks, FVG, barridos, BOS/CHoCH, oferta y demanda, Wyckoff) y patrones de velas medidos con reglas fijas; nuevo botón de patrones de velas y respuestas más estables
- v1.5.49 (#179, 2026-12-15): La pestaña de IA de Operar ya no abre una orden encima del gráfico, y la IA busca y dibuja patrones chartistas
- v1.5.48 (#178, 2026-12-14): La IA de Operar acepta el patrón hombro-cabeza-hombro
- v1.5.47 (#177, 2026-12-14): Operar: la última vela es la vela en vivo de cTrader y se actualiza con cada precio
- v1.5.46 (#176, 2026-12-14): Pantalla completa: formulario pegado a las pestañas y márgenes en la pestaña IA
- v1.5.45 (#175, 2026-12-14): Operar: tocar el símbolo en Posiciones, Órdenes o Historial abre su gráfico
- v1.5.44 (#174, 2026-12-14): Pestañas con barra deslizante y salto del ícono en toda la app
- v1.5.43 (#173, 2026-12-14): Pantalla completa: panel de compra más ancho y la pestaña IA con toda la altura
- v1.5.42 (#172, 2026-12-14): Operar: las pestañas Operar e IA miden lo mismo, también en pantalla completa, y se animan al cambiar
- v1.5.41 (#171, 2026-12-12): Operar: el ticket tiene dos pestañas, Operar con toda la orden e IA con el chat
- v1.5.40 (#170, 2026-12-12): Operar: la IA en una pestaña del ticket de orden, y el aviso para marcar el rango en el celular es una barra delgada
- v1.5.39 (#169, 2026-12-12): Chart AI reads the indicators on the chart and its RSI divergences
- v1.5.38 (#168, 2026-12-12): Operar: la barra del tooltip del mercado llega hasta el día en que abre, a tono con el «Abre en…»
- v1.5.37 (#167, 2026-12-12): Zona horaria del perfil guardada en la cuenta
- v1.5.36 (#166, 2026-12-12): Mi estrategia: el campo Texto de una nota acepta texto en iPhone
- v1.5.35 (#165, 2026-12-12): Operar: tooltip con el horario del mercado y gráfico, posiciones y órdenes visibles sin conexión con cTrader
- v1.5.34 (#164, 2026-12-12): Aviso de mantenimiento en Operar cuando cTrader o el broker no responden
- v1.5.33 (#163, 2026-12-12): Fondeos: cTrader sync retries when cTrader can't reach the broker, and sync errors show in plain words
- v1.5.32 (#160, 2026-12-12): Mi estrategia: fuentes para la IA, revisión de dibujos, ¿cumple mi plan? y dibujos sugeridos
- v1.5.31 (#161, 2026-12-12): Security hardening: security headers, CSP measured in report-only, functions only answer the INDAB site, stronger passwords, updated dependencies
- v1.5.30 (#158, 2026-12-12): Operar history and the order log show their lists in pages, with a page size to pick (10-100)
- v1.5.29 (#159, 2026-12-12): Feature flags: 'Solo superadmin' mode and testers per feature
- v1.5.28 (#156, 2026-12-11): Chart: previous highs/lows, order blocks and liquidity (ICT)
- v1.5.27 (#157, 2026-12-11): Charts keep their setup: Operar drawings per symbol, timeframe and indicator pane heights
- v1.5.26 (#154, 2026-12-11): Chart: EMA 20/50 and INDAB's own ICT indicators (killzones, pivots, FVG, BOS/CHoCH)
- v1.5.25 (#155, 2026-12-11): Superadmin panel: server check, feature flags and app error log
- v1.5.24 (#153, 2026-12-11): Operar: clearer refusal messages; cTrader's own text only in the order log
- v1.5.23 (#152, 2026-12-11): Operar: SL/TP and pending prices checked at the live price (⚠ on the label), line moves queued, exact SL/TP after a market fill
- v1.5.22 (#151, 2026-12-11): Operar: dragging SL/TP no longer fails with 'too close to the price' (prices rounded to the symbol digits)
- v1.5.21 (#150, 2026-12-11): Phone drawing cursor like TradingView (drag anywhere, tap to set), movable/foldable bar of the first 5 favourite tools that can be turned off, no ★ indicators menu, volume profile icon for Indicadores
- v1.5.20 (#149, 2026-12-11): Indicators and drawings windows (TradingView-style) with search, categories and favorites; starred drawing tools in a bar on the chart
- v1.5.19 (#146, 2026-12-11): More Fibonacci and Gann drawing tools, chart patterns (XABCD, Cypher, head and shoulders, ABCD, triangle, three drives) and Elliott combos
- v1.5.18 (#147, 2026-12-11): Operar e2e: the pretend cTrader keeps its trades across emulator workers, so the history test no longer fails at random
- v1.5.17 (#145, 2026-12-11): Operar: chart types (hollow and volume candles, bars, Heikin Ashi, lines, areas, baseline, columns, high-low)
- v1.5.16 (#144, 2026-12-11): AI question history on the Operar chart: the last 25, reopened on their range
- v1.5.15 (#143, 2026-12-11): AI answers scroll inside the card instead of being cut
- v1.5.14 (#142, 2026-12-11): AI daily limit follows the number of users with Operar
- v1.5.13 (#140, 2026-12-11): Operar: trade line turns white on dark chart backgrounds
- v1.5.12 (#141, 2026-12-11): Operar: ask the AI about a range of the chart
- v1.5.11 (#139, 2026-12-10): Operar: zoom and scroll stay when cTrader's bars replace the newest ones
- v1.5.10 (#138, 2026-12-10): Operar: SL/TP/orders drag only by their label; buy and sell at market in the + menu; no ticket scroll on live accounts; candles kept in sync with cTrader (forming bar every 5 s, closed bars at each new bar)
- v1.5.9 (#137, 2026-12-10): Operar: entry-to-exit line is black, over the candles, with dots at both ends
- v1.5.8 (#136, 2026-12-10): Operar: dashed line from entry to exit of each closed trade on the chart
- v1.5.7 (#135, 2026-12-10): Chart: 'Orden a mercado…' in the + menu, edit ✓ left of the size, indicator pane 85 px by default
- v1.5.6 (#134, 2026-12-10): Operar: snackbar says why cTrader refused an order (margin, market closed, size, stops and more), also in full screen; market orders wait for their fill or rejection
- v1.5.5 (#133, 2026-12-10): Phone menu: 'Usar INDAB como app' button (one tap on Android, guide with arrow on iPhone)
- v1.5.4 (#132, 2026-12-10): News: actual figures fill in by themselves from BLS and BEA (NFP, unemployment, CPI, PPI, JOLTS, advance GDP, core PCE)
- v1.5.3 (#131, 2026-12-10): Operar: Historial tab with closed trades from cTrader, INDAB news on the chart, official 2027 news dates
- v1.5.2 (#130, 2026-12-10): Operar card: 'from our own INDAB tool'
- v1.5.1 (#129, 2026-12-10): Operar: compact account and market status text in the full-screen strip; full screen fits Safari's visible height on iPhone

- v1.5.0 (#127, 2026-12-10): app versioning: version in the footer, `/changelog`, this file.

- #109 (2026-12-09) Add "Operar": trade your own cTrader account from INDAB
- #110 (2026-12-09) Operar: rate limits, fresh prices, admin order log and lots for any symbol
- #111 (2026-12-09) Add the superadmin role (set only in the console)
- #112 (2026-12-09) Operar: symbol search with icons, favourites and market status
- #113 (2026-12-10) Operar: price every second and instant order feedback
- #114 (2026-12-10) Personalize chart colors (candles, background, grid)
- #115 (2026-12-10) Operar: margin, pip value, risk lots and account % on SL/TP
- #116 (2026-12-10) Chart full screen, taller chart, aligned SL/TP switches
- #117 (2026-12-10) Chart height back, dark switch knob, info tips, drag grip everywhere
- #118 (2026-12-10) Operar: risk buttons adjust lots or move the stop loss
- #119 (2026-12-10) Operar: more chart history when scrolling back
- #120 (2026-12-10) Operar: panel de orden ajustado al gráfico y manito al arrastrar
- #121 (2026-12-10) Gráfico con su alto original fijo (sin estirar)
- #122 (2026-12-10) Tooltips (i) que no se cortan
- #123 (2026-12-10) Operar: panel compacto sin scroll y a la derecha en pantalla completa
- #124 (2026-12-10) Pantalla completa en celular estilo TradingView, temporalidades en menú y animaciones
- #125 (2026-12-10) Operar: panel de orden sin scroll y centrado en pantalla completa
- #126 (2026-12-10) Operar: cuenta, símbolo y favoritos en pantalla completa + pulso en mercado abierto
- #126 (2026-12-10) Operar: cuenta, símbolo y favoritos en pantalla completa + pulso en mercado abierto

## v1.4 · cTrader in funded accounts (2026-12-07, #90–#108)

cTrader connection in Funded accounts, Tools page, side menu and Excel and PDF export.

- #90 (2026-12-07) Fondeos: optional read-only Pepperstone (cTrader) sync
- #91 (2026-12-07) Fondeos: capital sources with per-investor returns
- #92 (2026-12-07) Herramientas: tools page with Fondeos and calendar cards in the header
- #93 (2026-12-07) Functions: run the daily broker sync where Cloud Scheduler exists
- #94 (2026-12-07) Header: side drawer menu on phones and tablets, Inicio link
- #95 (2026-12-07) Fondeos: share each account with chosen mentors and admins
- #96 (2026-12-07) Fondeos: locked tool card and admin review card
- #97 (2026-12-07) Fondeos: export to Excel and PDF report, tab icons, admin-only demo accounts
- #98 (2026-12-07) Phone-friendly money moves, investor-only report and PDF preview
- #99 (2026-12-07) Keep the funded account page inside phone screens
- #100 (2026-12-07) Show the cTrader logo and say any cTrader broker can connect
- #101 (2026-12-08) Goal lines for investors' returns on the funding balance chart
- #102 (2026-12-08) Create a funded account straight from cTrader
- #103 (2026-12-08) Ask for the account name before deleting a funded account
- #104 (2026-12-08) Run CI tests in parallel and split e2e in two shards
- #105 (2026-12-08) Encrypt cTrader tokens with their own key (BROKER_TOKEN_KEY)
- #106 (2026-12-08) Replace typed figures with cTrader's when an account is first connected
- #107 (2026-12-08) Polish the phone experience: no iOS zoom, compact lists, safer delete
- #108 (2026-12-08) Use the app's own confirmation dialog in Fondeos

## v1.3 · Funded accounts and server (2026-12-05, #85–#89)

Funded accounts with a monthly goal, reviews carousel, our own server and App Check protection.

- #85 (2026-12-05) Show landing reviews in a swipeable carousel
- #86 (2026-12-05) Add Fondeos: funded accounts with a monthly goal
- #87 (2026-12-07) Cloud Functions base with App Check-aware health check
- #88 (2026-12-07) Turn on App Check with Fraud Defense (reCAPTCHA Enterprise)
- #89 (2026-12-07) Docs: APIs needed for Cloud Functions deploys

## v1.2 · Grading v2 and live trading (2026-11-11, #74–#84)

Grading in R with discipline faults, trade journal, order editing and live trading.

- #74 (2026-11-11) Grade evaluations in R with discipline faults and a pass verdict
- #75 (2026-11-11) Add the trade journal, the new mentor rubric and a passing score per evaluation
- #76 (2026-11-11) Edit placed orders and positions from the order panel
- #77 (2026-11-11) Let admins and trainers be assigned to practice evaluations
- #78 (2026-11-11) Explain the allowed replay start days instead of Safari's "value must be ≤" bubble
- #79 (2026-11-11) Add live trading mode to the practice (gold, real-time candles)
- #80 (2026-11-11) Keep only practice sessions with at least one entry
- #81 (2026-11-11) Stop "ResizeObserver loop" error in the console
- #82 (2026-11-16) Ver la práctica desde los resultados de evaluaciones + botón Actualizar resultados
- #83 (2026-11-16) Resultados de evaluaciones: solo se actualizan con "Actualizar resultados"
- #84 (2026-11-19) Draw in the RSI pane and past the last candle

## v1.1 · Reviews, indicators and news (2026-11-06, #66–#73; #73 closed unmerged)

Student reviews, Gann box and classic indicators, our own news on the chart and Google sign-up.

- #66 (2026-11-06) Student reviews in the profile, picked by admins for the landing
- #67 (2026-11-07) Add a Gann box, classic indicators and indicator settings to the practice chart
- #68 (2026-11-08) Show economic news on the practice chart from INDAB's own calendar
- #69 (2026-11-09) Stop joining RSI divergence lines across divergences
- #70 (2026-11-09) Red "Terminar sesión" button with a confirmation dialog
- #71 (2026-11-09) Offer Google sign-up first and let mentors manage students
- #72 (2026-11-09) Harden Firestore quota use and add security headers

## v1.0 · First generation of students (2026-11-03, #63–#65)

First generation of students: evaluations by the clock, extra minutes and the INDAB score.

- #63 (2026-11-03) Run evaluations by the clock, hide dates until they close, add time zones
- #64 (2026-11-03) Let trainers give extra time or restart an evaluation attempt
- #65 (2026-11-03) Grade evaluations and prepare students: metrics, rubric, INDAB score, briefing, warnings

## v0.5 · Pro chart and material (2026-10-30, #52–#62)

Professional chart tools, sessions that survive a reload and a protected material library.

- #52 (2026-10-30) Practice chart: side-colored order lines, Elliott waves, volume tools, RSI divergences, saved indicators
- #53 (2026-10-30) Fix flaky indicators e2e test that blocked the deploy of #52
- #54 (2026-10-30) RSI divergences by strength (strong/medium/weak/hidden) + overbought/oversold shading
- #55 (2026-10-30) Pick practice, evaluations and forms up after a page reload
- #56 (2026-10-30) RSI divergences as TradingView marks them + drawings follow a stretched price scale
- #57 (2026-11-03) Redesign the practice replay controls as an animated transport bar
- #58 (2026-11-03) Keep practice sessions open until the student closes them
- #59 (2026-11-03) Study material library: videos, presentations and documents by link
- #60 (2026-11-03) Keep only the last free practice open
- #61 (2026-11-03) Add Google G logo to the Google sign-in button
- #62 (2026-11-03) Keep study material inside the academy (watermark, sandboxed player, sharing tips)

## v0.4 · Forms and mentorships (2026-10-26, #35–#51)

Evaluation forms, users, mentorships, mentor dashboard, notes, dark mode and installable app.

- #35 (2026-10-26) Add scored evaluation forms and illustrated admin cards
- #36 (2026-10-26) Move admin user management to its own page
- #37 (2026-10-26) Duplicate evaluation forms and practice evaluations, icon action buttons
- #38 (2026-10-26) Three-dot actions menu on form and evaluation cards
- #39 (2026-10-26) Add filters and pagination to practice sessions and results
- #40 (2026-10-26) Make the economic calendar public with ForexFactory-style impact folders
- #41 (2026-10-26) Add mentorships to group students and assign forms and evaluations to them
- #42 (2026-10-26) Practice chart: TradingView drawing tools, only EMA 100/200 averages
- #43 (2026-10-26) Practice chart: Fibonacci with Cris's TradingView levels and colors
- #44 (2026-10-26) Open finished practice charts on the replay, from its first bar
- #45 (2026-10-27) Add light and dark mode to the account menu
- #46 (2026-10-27) Add mentor dashboard for each mentorship
- #47 (2026-10-27) Add mentor notes and a notification bell
- #48 (2026-10-27) Fit the date filters on iPhone screens
- #49 (2026-10-27) Make the site an installable app (PWA)
- #50 (2026-10-27) Practice: 1:200 leverage, clearer multiple open trades, margin refusals on the chart
- #51 (2026-10-28) Hide the "Install app" option for now

## v0.3 · Languages and evaluations (2026-10-24, #18–#34)

Three languages, profile, evaluations and ranking, economic calendar, gold market data and SEO.

- #18 (2026-10-24) Translate the site to Spanish, English and Portuguese
- #19 (2026-10-24) Add an avatar menu in the header and a profile page
- #20 (2026-10-24) Add practice evaluations, a trainer role and an evaluation ranking
- #21 (2026-10-24) Add a live economic calendar to the academy
- #22 (2026-10-24) Add orders from the chart's "+" menu and set them up on their line
- #23 (2026-10-24) Show the academy home as illustrated section cards
- #24 (2026-10-24) Add a bouncing logo loader and favicons made from the logo
- #25 (2026-10-24) SEO for public pages and lighter first load
- #26 (2026-10-24) Sticky header with flag language menu and sliding section underline
- #27 (2026-10-24) Practice gold from Binance's XAUUSDT perpetual, in gold's trading hours
- #28 (2026-10-24) Ask for birth date and WhatsApp, confirm emails and list open sessions
- #29 (2026-10-24) Draw on the practice chart as in TradingView's app, with tool menus and timeframes on top
- #30 (2026-10-24) Show the copyright and developer credit footer on every page
- #31 (2026-10-24) Show trades as TradingView position boxes and step through them in session reviews
- #32 (2026-10-24) Mark where the replay started with a dotted line once it is over
- #33 (2026-10-24) Header: About us and Contact us links, Eleva hidden for now
- #34 (2026-10-24) Landing: real social networks, drop unverified figures

## v0.2 · Landing and practice (2026-10-23, #8–#17)

First landing page and trading practice with chart replay.

- #8 (2026-10-23) Add chart-replay trading practice to the academy
- #9 (2026-10-23) Landing page: first draft with all sections
- #10 (2026-10-23) Landing page: footer credit and scroll effects
- #11 (2026-10-23) Trading practice: TradingView-style trading with lots, timeframes, chart tools and admin review
- #12 (2026-10-23) Move the learning material into the academy area
- #13 (2026-10-23) Trading practice: refit the chart when switching timeframes
- #14 (2026-10-23) Trading practice: session stats, Fibonacci/rectangle drawings and start date
- #15 (2026-10-23) Trading practice: TradingView-style order lines and "+" price menu
- #16 (2026-10-23) Trading practice: test that all timeframes agree
- #17 (2026-10-23) Trading practice: touch drags, lots on the chart and INDAB logo

## v0.1 · Foundations (2026-10-22, #1–#7)

Project foundations: Firebase, hosting, admin area, continuous integration and tests.

- #1 (2026-10-22) Connect the indab-academy Firebase project
- #2 (2026-10-22) Expand README, complete .gitignore and add the indab-dev project skill
- #3 (2026-10-22) Firebase Hosting: cache headers and GitHub Actions deploy
- #4 (2026-10-23) Add admin area to manage user roles and academy access
- #5 (2026-10-23) CI/CD: run tests on every PR and gate deploys on them
- #6 (2026-10-23) Add unit, rules and end-to-end tests and run them in CI
- #7 (2026-10-23) Delete preview sites when their PR closes
