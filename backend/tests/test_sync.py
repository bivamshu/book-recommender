import time

import pytest

from booktracker import sync as sync_module


def test_changes_reach_the_other_device(phone, laptop):
    laptop.sync(laptop.edit("book", "b", 10, title="Dune", rating=4.5))
    phone.sync()
    assert phone.data("book", "b")["title"] == "Dune"
    assert phone.data("book", "b")["rating"] == 4.5
    assert phone.sync()["records"] == []


def test_edits_to_different_fields_both_survive(phone, laptop):
    laptop.sync(laptop.edit("book", "b", 10, title="Dune"))
    phone.sync(phone.edit("book", "b", 20, rating=5))
    laptop.sync(laptop.edit("book", "b", 15, status="reading"))
    phone.sync()
    for device in (phone, laptop):
        data = device.data("book", "b")
        assert (data["rating"], data["status"]) == (5, "reading")


@pytest.mark.parametrize("newest_first", [True, False])
def test_newest_edit_wins_whatever_order_they_arrive(phone, laptop, newest_first):
    laptop.sync(laptop.edit("book", "b", 10, title="Dune"))
    old, new = laptop.edit("book", "b", 20, rating=2), phone.edit("book", "b", 30, rating=4)
    for change in (new, old) if newest_first else (old, new):
        phone.sync(change)
    assert phone.data("book", "b")["rating"] == 4


def test_sending_a_change_twice_does_nothing_more(phone):
    change = phone.edit("book", "b", 10, title="Dune")
    first = phone.sync(change)["rev"]
    phone.since = 0
    assert phone.sync(change)["rev"] == first


@pytest.mark.parametrize("phone_is_newer", [True, False])
def test_reviews_edited_on_two_devices_are_both_kept(phone, laptop, phone_is_newer):
    laptop.sync(laptop.edit("book", "b", 10, title="Dune", review="Good"))
    laptop.sync(laptop.edit("book", "b", 20, base={"review": "Good"}, review="Laptop"))
    at = 30 if phone_is_newer else 15
    change = phone.edit("book", "b", at, base={"review": "Good"}, review="Phone")
    phone.sync(change)
    phone.sync(change)  # A repeat after a lost reply must not add a second conflict.
    [conflict] = phone.live("conflict").values()
    kept = phone.data("book", "b")["review"]
    assert {kept, conflict["text"]} == {"Laptop", "Phone"}
    assert kept == ("Phone" if phone_is_newer else "Laptop")
    assert (conflict["record_id"], conflict["field"]) == ("b", "review")


def test_editing_a_review_normally_is_not_a_conflict(phone):
    phone.sync(phone.edit("book", "b", 10, title="Dune", review="One"))
    phone.sync(phone.edit("book", "b", 20, base={"review": "One"}, review="Two"))
    phone.sync(phone.edit("book", "b", 30, base={"review": "Two"}, review="Three"))
    assert phone.live("conflict") == {}


def test_delete_reaches_the_other_device(phone, laptop):
    laptop.sync(laptop.edit("annotation", "a", 10, note="hi"))
    phone.sync()
    laptop.sync(laptop.delete("annotation", "a", 20))
    phone.sync()
    assert phone.live("annotation") == {}


def test_a_later_edit_beats_a_delete_and_an_earlier_one_does_not(phone, laptop):
    laptop.sync(laptop.edit("annotation", "a", 10, note="one"), laptop.delete("annotation", "a", 20))
    phone.sync(phone.edit("annotation", "a", 15, color="#ffffff"))
    assert phone.live("annotation") == {}
    phone.sync(phone.edit("annotation", "a", 30, note="two"))
    assert phone.live("annotation")["a"]["note"] == "two"


def test_highlighting_a_deleted_book_brings_it_back(phone, laptop):
    laptop.sync(laptop.edit("book", "b", 10, title="Dune"))
    laptop.sync(laptop.delete("book", "b", 20))
    phone.sync(phone.edit("annotation", "old", 15, book_id="b", note="before"))
    assert phone.live("book") == {}
    phone.sync(phone.edit("annotation", "new", 30, book_id="b", note="after"))
    assert phone.live("book")["b"]["title"] == "Dune"


def test_a_fast_clock_does_not_win_forever(phone, laptop):
    future = int(time.time() * 1000) + 10**9
    phone.sync(phone.edit("book", "b", future, title="Dune", rating=1))
    time.sleep(0.01)
    laptop.sync(laptop.edit("book", "b", int(time.time() * 1000), rating=5))
    assert laptop.data("book", "b")["rating"] == 5


def test_a_bad_change_is_refused_without_blocking_the_rest(phone):
    reply = phone.sync(
        phone.edit("book", "b", 10, title="Dune", rating=9),
        phone.edit("nonsense", "x", 10),
        phone.edit("book", "c", 10, colour="red"),
        phone.edit("book", "d", 10, title="Emma"),
    )
    assert [item["op"] for item in reply["rejected"]] == ["phone-1", "phone-2", "phone-3"]
    assert list(phone.live("book")) == ["d"]


def test_large_libraries_arrive_in_pages(phone, laptop, monkeypatch):
    monkeypatch.setattr(sync_module, "PAGE_SIZE", 3)
    laptop.sync(*(laptop.edit("book", f"big{n}", 10, title="x") for n in range(5)))
    for n in range(4):
        laptop.sync(laptop.edit("book", f"small{n}", 10, title="x"))
    for _ in range(20):
        if not phone.sync()["more"]:
            break
    assert len(phone.live("book")) == 9


def test_a_replaced_library_asks_devices_to_send_everything(phone):
    phone.sync(phone.edit("book", "b", 10, title="Dune"))
    phone.server_id = "some other library"
    reply = phone.sync(phone.edit("book", "c", 10, title="Emma"))
    assert reply["reset"] and reply["records"] == []


def test_a_library_restored_from_an_old_backup_is_noticed(phone):
    phone.sync(phone.edit("book", "b", 10, title="Dune"))
    phone.since = 99
    assert phone.sync()["reset"]


def test_other_sites_cannot_call_the_api(client):
    evil = client.post("/api/sync", json={}, headers={"Origin": "https://evil.example"})
    assert evil.status_code == 403
    assert client.get("/api/export", headers={"Host": "evil.example"}).status_code == 400
    own = client.post("/api/sync", json={}, headers={"Origin": "http://testserver"})
    assert own.status_code == 200
