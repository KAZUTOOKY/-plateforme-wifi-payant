export function HelpPage() {
  return (
    <section className="portal-page portal-narrow-page">
      <div className="portal-page-heading">
        <p className="portal-eyebrow">NOUS SOMMES LÀ POUR VOUS GUIDER</p>
        <h1>Aide et assistance</h1>
        <p className="portal-lead">Les réponses essentielles pour comprendre le parcours d’accès Wi-Fi.</p>
      </div>
      <div className="portal-faq">
        <details open>
          <summary>Comment me connecter au Wi-Fi ?</summary>
          <p>Sélectionnez le réseau Wi-Fi fourni sur place, puis ouvrez cette page. La disponibilité du réseau et l’activation de l’accès doivent être confirmées par le service concerné.</p>
        </details>
        <details>
          <summary>Comment acheter un forfait ?</summary>
          <p>Consultez les forfaits actifs, choisissez-en un, vérifiez le récapitulatif puis suivez les instructions du moyen de paiement proposé. Dans cette version, le paiement est une démonstration et aucun débit n’est possible.</p>
        </details>
        <details>
          <summary>Comment est calculé le temps restant ?</summary>
          <p>Le serveur est la source de vérité. La page affiche la dernière valeur reçue et ne fait pas de décompte local.</p>
        </details>
        <details>
          <summary>Pourquoi le temps peut-il se mettre en pause ?</summary>
          <p>Le temps peut être suspendu lorsque la session est interrompue, selon les règles du forfait et l’état communiqué par le système.</p>
        </details>
        <details>
          <summary>Que faire si un paiement n’est pas confirmé ?</summary>
          <p>Vérifiez le statut auprès de votre opérateur et contactez l’assistance du réseau avant de recommencer. Cette démonstration ne traite aucun paiement réel.</p>
        </details>
        <details>
          <summary>Que faire si je perds la connexion ?</summary>
          <p>Vérifiez que vous êtes toujours à portée du réseau Wi-Fi puis consultez l’état de votre accès. Si le problème persiste, contactez l’assistance sur place.</p>
        </details>
      </div>
      <section className="portal-contact-card">
        <p className="portal-eyebrow">CONTACT</p>
        <h2>Besoin d’un accompagnement ?</h2>
        <p>Les coordonnées de l’assistance ne sont pas encore configurées. Adressez-vous à l’exploitant du réseau sur place.</p>
      </section>
      <section className="portal-terms" id="conditions">
        <p className="portal-eyebrow">INFORMATIONS</p>
        <h2>Conditions d’utilisation</h2>
        <p>Les forfaits et leur validité sont configurés par l’exploitant. Un forfait est associé à un seul appareil. Les fonctionnalités de paiement et d’accès réseau présentées dans cette interface restent simulées jusqu’à leur intégration et validation.</p>
      </section>
    </section>
  );
}
