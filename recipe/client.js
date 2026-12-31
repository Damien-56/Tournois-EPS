import {mount} from './pool.js';
import {projectTableTennisMeetingToModel} from './projection.js';
mount('tournois-sport-individuel',{
  inspect(envelope){
    const {tournament}=projectTableTennisMeetingToModel(envelope);
    if(tournament.id!==envelope.entityId||tournament.matches.length!==Object.keys(envelope.payload.matches).length)throw Error('Projection Tournois incomplète');
    tournament.groupSize=Object.keys(envelope.payload.players).length;
    return tournament;
  }
});

