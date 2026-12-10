"""The Curriculum Studio over HTTP (ADR 0211). Only wiring: the rules are `engine.curriculum.studio`'s. The website asks
with the engine's key and the signed-in person's email as `actor`."""

from fastapi import APIRouter, Depends, HTTPException

from engine.api.deps import get_conn, get_tenant_id, require_engine_key, studio_staff
from engine.curriculum import studio

keyed = APIRouter(dependencies=[Depends(require_engine_key)])


@keyed.get("/studio/builds")
def builds(actor: str, conn=Depends(get_conn, scope="function"), tenant=Depends(get_tenant_id)) -> dict:
    """Every curriculum being built, each with its ten steps and two gates. 403 without the `studio` right."""
    studio_staff(conn, actor)
    return {"builds": studio.builds(conn, tenant)}


@keyed.get("/studio/builds/{build_id}")
def one_build(
    build_id: str, actor: str, conn=Depends(get_conn, scope="function"), tenant=Depends(get_tenant_id)
) -> dict:
    """One curriculum's run: its chain, each step with its outputs per tab. 403 without the `curriculum` right; 404
    for a build the school does not have."""
    studio_staff(conn, actor)
    found = studio.build(conn, tenant, build_id)
    if found is None:
        raise HTTPException(status_code=404, detail="The school has no such curriculum.")
    return {"build": found}
