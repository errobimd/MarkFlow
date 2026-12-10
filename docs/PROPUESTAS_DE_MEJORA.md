# Propuestas de Mejora y Nuevas Funcionalidades

Documento de ideas y hoja de ruta para futuras versiones de **MarkFlow**, basado en el estado actual de la extensión (`v1.2.2`).

---

## 1. ✅ [Hecho] Soporte de enlaces tipo Obsidian (`[[WikiLinks]]`)
- **Motivación:** Muchos apuntes técnicos y bóvedas de Obsidian utilizan enlaces internos como `[[normalización]]` o `[[Estocástico|probabilística]]`.
- **Propuesta:** Añadir un plugin de `markdown-it` que detecte `[[destino]]` y `[[destino|alias]]`, mostrando el alias limpio y resolviendo el enlace hacia archivos `.md` hermanos (o destacándolos visualmente cuando no exista destino local).

## 2. ✅ [Hecho] Buscador y plegado en el Esquema
- **Motivación:** En documentos extensos con múltiples niveles (`H1`–`H6`), localizar una sección concreta requiere desplazarse por el árbol.
- **Propuesta:**
  - Campo de búsqueda rápida en la parte superior de la pestaña **Esquema** para filtrar encabezados en tiempo real.
  - Botones de **Expandir todo / Colapsar todo** y plegado individual por sección.

## 3. ✅ [Hecho] Exportar e importar anotaciones (JSON y Markdown)
- **Motivación:** Actualmente las anotaciones se guardan en `chrome.storage.local` asociadas a la URL del documento. Si se cambia de ordenador o se mueve el archivo de carpeta, se pierde la referencia.
- **Propuesta:**
  - Botón **Exportar JSON** para realizar copias de seguridad y botón **Importar JSON** en la pestaña **Anotaciones**.
  - Botón **Copiar resumen en Markdown** para extraer todas las citas, subrayados y comentarios del documento en un formato listo para pegar.

## 4. ✅ [Hecho] Explorador de carpeta local (Sidebar de archivos)
- **Motivación:** Poder navegar por un curso o repositorio local con múltiples archivos `.md` sin tener que abrir cada uno manualmente en el navegador.
- **Propuesta:** Añadir una pestaña **Archivos** en el panel lateral usando la *File System Access API* del navegador para listar el árbol de directorios y cambiar de documento en la misma pestaña.

## 5. Modo Presentación (Diapositivas)
- **Motivación:** Facilitar la exposición de apuntes técnicos, fórmulas KaTeX y diagramas Mermaid directamente desde el navegador.
- **Propuesta:** Vista a pantalla completa que divida el documento por separadores `---` (o por encabezados `H1`/`H2`), con navegación por teclado (`←` / `→` / `Esc`).

## 6. Indicador de progreso y tiempo de lectura
- **Motivación:** Dar contexto visual del avance en documentos largos.
- **Propuesta:** Barra de progreso fina en la parte superior de la ventana y un indicador discreto al pie del documento con el conteo de palabras, caracteres y tiempo estimado de lectura.
