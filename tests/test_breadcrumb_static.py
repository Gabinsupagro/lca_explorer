# SPDX-FileCopyrightText: 2026 Adrien Burg and LCA Explorer contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""The steps of the tree and their breadcrumb at the foot of Explore, in the page's script (no browser here)."""

from page_source import APP, body  # noqa: E402,F401


def test_each_step_is_named_by_describe_edit():
    tab = body("TabTree")
    assert "describeEdit(before.edits, edits, namesBefore.current)" in tab
    names = body("describeEdit")
    for label in ("Merge (", "Unmerge", "\"Group\" : \"Rule\"", "Ungroup: ", "Others: ", "Pin: ", "Unpin: ", "Cut-off ",
                  "Group by product ", "Replaced input", "Rename: "):
        assert label in names, label
    assert names.rstrip().endswith("return null;\n}")  # not a change of the tree: no crumb


def test_reset_view_is_a_step():
    tab = body("TabTree")
    reset = tab[tab.index("function resetView("):tab.index("function undoLast") if "function undoLast" in tab else None]
    assert 'nextLabel.current = { label: "Reset"' in reset


def test_undo_and_the_breadcrumb_travel_through_the_same_steps():
    tab = body("TabTree")
    assert "const undoLast = () => travel(undoSteps.length - 1);" in tab
    assert "setRedoSteps([]);" in tab  # a new change drops the steps ahead
    assert "travel(c.target)" in tab


def test_the_breadcrumb_is_at_the_foot_of_explore_beside_the_export():
    tab = body("TabTree")
    foot = tab[tab.index('<div class="toolbar">'):tab.index("</section>`;")]
    assert foot.index("<${Breadcrumb}") < foot.index("<${TreeExport}")
    crumb = body("Breadcrumb")
    assert 'aria-label="Steps of the tree"' in crumb and "… (${folded.length})" in crumb
    assert "ahead" in crumb and 'aria-current=' in crumb


def test_a_group_or_merge_is_named_in_place_in_the_same_step():
    tab = body("TabTree")
    assert 'nameNew(groupRows(selectedRows), "Group")' in tab and 'nameNew(mergeRows(selectedRows), "Merge")' in tab
    assert "groupName" not in tab and 'placeholder="group name"' not in tab  # no name typed before
    rename = tab[tab.index("function rename("):tab.index("function nameNew(")]
    assert "change: { label: `${made.kind}: ${final}`" in rename
    assert "amendStep.current = true" in rename  # the name's change is part of the group's step
    assert "if (amendStep.current && before && before.key !== editKey) amendStep.current = false;" in tab
