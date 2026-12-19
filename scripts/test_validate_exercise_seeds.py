"""Testes do validador de seeds (issue #138).

Rodar da raiz do repo (o discover põe scripts/ no sys.path):
  python -m unittest discover -s scripts -p "test_*.py"
"""
from __future__ import annotations

import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import validate_exercise_seeds as validador


def rodar_validador() -> tuple[int, str]:
    """Executa main() com listas de erro/warning isoladas e captura a saída."""
    saida = io.StringIO()
    with mock.patch.object(validador, "errors", []), \
            mock.patch.object(validador, "warnings", []), \
            mock.patch.object(sys, "argv", ["validate_exercise_seeds.py"]), \
            contextlib.redirect_stdout(saida):
        codigo = validador.main()
    return codigo, saida.getvalue()


class CatalogoExistenteTest(unittest.TestCase):
    def test_lista_de_ids_existentes_nao_e_vazia(self) -> None:
        # #138: o catálogo embutido saiu de ExpoSQLiteDatabaseClient.ts para
        # migrations.ts e o validador passou a comparar com uma lista vazia.
        ids = validador.load_catalog_ids()

        self.assertGreater(len(ids), 0)
        self.assertIn("seed-ex-001", ids)
        self.assertTrue(any(i.startswith("gif-ex-") for i in ids))

    def test_execucao_reporta_catalogo_existente_com_ids(self) -> None:
        _, saida = rodar_validador()

        self.assertIn("catálogo existente:", saida)
        self.assertNotIn("catálogo existente: 0 ID(s)", saida)

    def test_catalogo_vazio_vira_erro_em_vez_de_passar_em_silencio(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            sem_catalogo = Path(tmp) / "migrations.ts"
            sem_catalogo.write_text("export const migrations = [];\n", encoding="utf-8")
            with mock.patch.object(validador, "CATALOG_SOURCE", sem_catalogo):
                codigo, saida = rodar_validador()

        self.assertEqual(codigo, 1)
        self.assertIn("catálogo existente vazio", saida)


if __name__ == "__main__":
    unittest.main()
