"""
Apaga os registros de idempotência do submit mais antigos que
FORMULARIO_PCI_IDEMPOTENCIA_DIAS (padrão 30). Rode via cron, por exemplo
uma vez por dia. O prazo precisa ser maior que o tempo máximo que um
aparelho fica offline com envios na fila.
"""

from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand
from django.utils import timezone

from formulario_pci.models import EnvioProcessado


class Command(BaseCommand):
    help = "Apaga registros de idempotência do submit mais antigos que FORMULARIO_PCI_IDEMPOTENCIA_DIAS (padrão 30)."

    def handle(self, *args, **options):
        dias = getattr(settings, "FORMULARIO_PCI_IDEMPOTENCIA_DIAS", 30)
        limite = timezone.now() - timedelta(days=dias)
        apagados, _ = EnvioProcessado.objects.filter(criado_em__lt=limite).delete()
        self.stdout.write(f"{apagados} registro(s) de idempotência apagado(s) (mais de {dias} dias).")
