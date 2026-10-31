"""IDs for patients and screenings must not collide (they used to be 4 random digits)."""
import re


def test_many_patients_and_screenings_have_unique_ids(client, asha_headers, screening_body):
    patient_ids, screening_ids = set(), set()
    for i in range(150):
        r = client.post("/api/patients", json={"name": f"Id Test {i}", "age": 40, "gender": "female"},
                        headers=asha_headers)
        assert r.status_code == 201, r.text
        pid = r.json()["patient_id"]
        assert re.fullmatch(r"P-[0-9a-f]{12}", pid)
        patient_ids.add(pid)
        if i < 40:
            s = client.post("/api/screenings", json={**screening_body, "patient_id": pid}, headers=asha_headers)
            assert s.status_code == 201, s.text
            screening_ids.add(s.json()["screening_id"])
    assert len(patient_ids) == 150
    assert len(screening_ids) == 40
    assert all(re.fullmatch(r"S-[0-9a-f]{12}", x) for x in screening_ids)
