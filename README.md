# MarkFlow

Visor de Markdown ligero y de código abierto para Chrome, Edge y otros navegadores basados en Chromium. Renderiza archivos `.md` locales o remotos directamente en la pestaña del navegador con soporte avanzado para **Obsidian WikiLinks**, **anotaciones locales**, **Mermaid v12.4.1** y **KaTeX v0.19.1**.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Abre cualquier archivo `.md`, `.markdown`, `.mkd` o `.mdx` desde disco (`file://`) o desde la web (`http(s)://`) y **MarkFlow** lo transforma en un documento interactivo sin enviar tus datos a ningún servidor.

## Funcionalidades

**Renderizado**

- **GitHub Flavored Markdown:** tablas, listas de tareas, tachado, notas al pie y autoenlaces.
- **Alertas estilo GitHub:** Note, Tip, Important, Warning y Caution.
- **Sintaxis extendida:** subíndices, superíndices, texto insertado y resaltado, abreviaturas, listas de definiciones, contenedores personalizados y emojis.
- **Enlaces tipo Obsidian (`[[WikiLinks]]`):** soporte para `[[nota]]`, `[[nota|alias]]` y `[[nota#sección|alias]]`, con **vista previa flotante redimensionable** al pasar el ratón y navegación directa entre notas.
- **Resaltado de sintaxis:** `highlight.js` con botón de copia y 14 temas de color.
- **Diagramas Mermaid (v12.4.1):** visor modal interactivo con **Zoom `+`/`−`**, **Centrar**, **1:1**, arrastre (pan), descarga (PNG/SVG/JPEG) e **impresión PDF sin cortes entre páginas**.
- **Fórmulas matemáticas LaTeX (KaTeX v0.19.1):** soporte completo para `$...$`, `$$...$$`, `\(...\)` y `\[...\]`.

**Lectura y Productividad**

- **Panel lateral derecho (`Esquema` | `Anotaciones`):**
  - **Esquema (`H1`–`H6`):** árbol colapsable con botones de expandir/colapsar todo y **buscador integral** (filtra encabezados y busca texto completo en el documento con contador y navegación `▲` / `▼`).
  - **Anotaciones locales persistentes:** selecciona texto para **resaltar** (4 colores), **subrayar** o añadir **comentarios** (con icono de burbuja, edición y borrado). Se guardan en `chrome.storage.local` por documento y permiten **Exportar JSON**, **Importar JSON** y **Copiar resumen en Markdown**.
- **Explorador de archivos local (panel izquierdo):** abre una carpeta o bóveda de Obsidian (*File System Access API*), navega por su árbol jerárquico colapsable, filtra archivos y usa los botones **Atrás / Adelante (`←` / `→`)** o los del navegador para volver entre notas. Se puede ocultar para ampliar el ancho de lectura.
- **Temas y lectura:** modo claro, oscuro y automático, vista centrada o ancho completo, vista de código fuente, visor de imágenes, selección de fuentes, auto-refresh, atajos de teclado e interfaz en 12 idiomas.

## Instalación

### Desde Releases (sin compilar)
1. Descarga `markview-<versión>.zip` desde [Releases](https://github.com/errobimd/MarkFlow/releases) y descomprímelo.
2. Abre `chrome://extensions/` (o `edge://extensions/`) y activa **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y selecciona la carpeta descomprimida.
4. En **Detalles** de la extensión, activa **Permitir acceso a las URL de archivo** para abrir archivos locales.

### Desde código fuente
Requisitos: Node.js 20+ y pnpm 8+.

```bash
git clone https://github.com/errobimd/MarkFlow.git
cd MarkFlow
pnpm install
pnpm run build
```

Luego carga la carpeta `extension/` generada en `chrome://extensions/`. `pnpm run build` también genera el paquete `.zip` en `dist/`.

## Privacidad

Todo el renderizado ocurre localmente en la pestaña del navegador. MarkFlow no incluye analíticas ni telemetría, y tus documentos y anotaciones nunca salen de tu equipo (`chrome.storage.local` e `IndexedDB`).

## Documentación

- [Guía de desarrollo](docs/DEVELOPMENT.md)
- [Arquitectura](docs/ARCHITECTURE.md)
- [Propuestas de mejora](docs/PROPUESTAS_DE_MEJORA.md)
- [Política de seguridad](SECURITY.md)
- [Registro de cambios](CHANGELOG.md)

## Licencia

[MIT](LICENSE).
