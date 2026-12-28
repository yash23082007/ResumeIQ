"""Upgrade legacy installations and protect existing share tokens."""
import hashlib
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"


def upgrade():
    connection = op.get_bind()
    columns = {c["name"] for c in sa.inspect(connection).get_columns("analyses")}
    for column in (
        sa.Column("stage", sa.String(32)),
        sa.Column("progress", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("errorCode", sa.String(64)),
        sa.Column("errorMessage", sa.Text()),
        sa.Column("methodologyVersion", sa.String(16)),
        sa.Column("durationMs", sa.Integer()),
    ):
        if column.name not in columns:
            op.add_column("analyses", column)
    links = sa.table("review_links", sa.column("id"), sa.column("token"))
    for key, token in connection.execute(sa.select(links.c.id, links.c.token)).all():
        connection.execute(links.update().where(links.c.id == key).values(
            token=hashlib.sha256(token.encode()).hexdigest()))


def downgrade():
    raise RuntimeError("Share token hashing is irreversible. Restore the pre-upgrade backup.")
