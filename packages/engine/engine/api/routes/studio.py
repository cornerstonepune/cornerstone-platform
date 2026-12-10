"""The Curriculum Studio over HTTP (ADR 0211). Only wiring: the rules are `engine.curriculum.studio`'s. The website asks
with the engine's key and the signed-in person's email as `actor`."""

from fastapi import APIRouter, Depends

from engine.api.deps import get_conn, get_tenant_id, require_engine_key, studio_staff
from engine.curriculum import studio

keyed = APIRouter(dependencies=[Depends(require_engine_key)])


@keyed.get("/studio/builds")
def builds(actor: str, conn=Depends(get_conn, scope="function"), tenant=Depends(get_tenant_id)) -> dict:
    """Every curriculum being built, each with its ten steps and two gates. 403 without the `studio` right."""
    studio_staff(conn, actor)
    return {"builds": studio.builds(conn, tenant)}
