"""Account recovery and provider identity."""
from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"


def upgrade():
    op.add_column("users", sa.Column("sessionVersion", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("users", sa.Column("resetDigest", sa.String(64)))
    op.add_column("users", sa.Column("resetUntil", sa.Integer()))
    op.add_column("users", sa.Column("oauthSubject", sa.String(255)))
    op.create_index("ix_users_resetDigest", "users", ["resetDigest"])
    op.create_index("ix_users_oauthSubject", "users", ["oauthSubject"], unique=True)


def downgrade():
    op.drop_index("ix_users_oauthSubject", table_name="users")
    op.drop_index("ix_users_resetDigest", table_name="users")
    for name in ("oauthSubject", "resetUntil", "resetDigest", "sessionVersion"):
        op.drop_column("users", name)
