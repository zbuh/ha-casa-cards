# casa-cards — desenvolvimento

Fonte em `/config/.ha_mcp/casa-cards` (vai para os backups da HA; o Mac vê-a em `/Volumes/config/.ha_mcp/casa-cards`).

- `node_modules` **não** fica na config: no add-on é um symlink para `/data/home/.cache/casa-cards/node_modules`.
  Se faltar (add-on reinstalado, ou no Mac): `rm -f node_modules && npm install` (no Mac fica uma pasta normal, ignorada pelo git).
- Compilar e publicar no HA: `npm run build && ./publicar.sh` (copia `dist/casa-cards.js` para `/config/www/casa-cards/` e sobe o `?v=` do recurso).
- Testes: `npm test` · tipos: `npm run typecheck`.
- GitHub: zbuh/ha-casa-cards (commits como `Nuno Martins <nuno@hubz.net>` — `git config user.email` definido no repositório). Versões: `npm version patch` → `git push --follow-tags` → `gh release create vX.Y.Z dist/casa-cards.js` (o HACS instala o ficheiro da release).
