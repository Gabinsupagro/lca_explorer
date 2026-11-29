"""The cumulative impacts G are computed once and cached next to the model files."""

import numpy as np

from lca_viewer import model as model_module
from lca_viewer.model import BuiltDatabase


def test_g_is_read_from_its_cache_the_second_time(linear_chain_model, tmp_path, monkeypatch):
    linear_chain_model.save(tmp_path)
    first = BuiltDatabase.load(tmp_path)
    G = first.G.copy()
    assert (tmp_path / "G.npy").exists() and (tmp_path / "G.json").exists()

    def no_solve(*args, **kwargs):
        raise AssertionError("G was computed again")

    monkeypatch.setattr(model_module, "Solver", no_solve)
    second = BuiltDatabase.load(tmp_path)
    np.testing.assert_allclose(second.G, G)


def test_g_is_computed_again_when_the_model_files_change(linear_chain_model, tmp_path):
    linear_chain_model.save(tmp_path)
    BuiltDatabase.load(tmp_path).G
    # the model is built again with other amounts: the cached G is not its G
    changed = BuiltDatabase(A=linear_chain_model.A * 2, B=linear_chain_model.B, activities=linear_chain_model.activities,
                       flows=linear_chain_model.flows, methods=linear_chain_model.methods)
    changed.save(tmp_path)
    reloaded = BuiltDatabase.load(tmp_path)
    np.testing.assert_allclose(reloaded.G, changed.G)


def test_a_model_without_a_folder_has_no_cache(linear_chain_model):
    assert linear_chain_model._directory is None
    assert linear_chain_model.G.shape[0] == linear_chain_model.size
