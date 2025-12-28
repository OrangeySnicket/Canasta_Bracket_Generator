document.addEventListener('DOMContentLoaded', () => {
    const generateBtn = document.getElementById('generate-btn');
    const participantsInput = document.getElementById('participants');
    const outputSection = document.getElementById('output-section');
    const progressContainer = document.getElementById('progress-container');
    const progressText = document.getElementById('progress-text');
    const leaderboardSidebar = document.getElementById('leaderboard-sidebar');

    // State for scores
    // Structure: { "roundIndex-gameIndex": { t1: score, t2: score } }
    let gameScores = {};
    let currentParticipants = [];

    generateBtn.addEventListener('click', async () => {
        const input = participantsInput.value.trim();

        if (!input) {
            alert('Please enter participant names or a count.');
            return;
        }

        generateBtn.disabled = true;
        generateBtn.textContent = 'Generating...';
        outputSection.style.display = 'none';
        outputSection.style.display = 'none';
        progressContainer.style.display = 'block';
        progressText.textContent = 'Starting simulation...';

        try {
            const response = await fetch('/generate', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ input: input }),
            });

            if (!response.ok) {
                throw new Error('Network response was not ok');
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();

            let buffer = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');

                // Process all complete lines
                buffer = lines.pop();

                for (const line of lines) {
                    if (!line.trim()) continue;

                    try {
                        const data = JSON.parse(line);

                        if (data.progress !== undefined) {
                            progressText.textContent = `Simulating Bracket ${data.progress.toLocaleString()} of ${data.total.toLocaleString()}`;
                        } else if (data.result !== undefined) {
                            renderBracket(data.result);
                            renderBracket(data.result);
                            outputSection.style.display = 'block';
                            leaderboardSidebar.style.display = 'flex';
                            progressContainer.style.display = 'none';
                            outputSection.scrollIntoView({ behavior: 'smooth' });

                            // Initialize leaderboard
                            if (data.result.stats) {
                                currentParticipants = data.result.stats.map(p => p.name);
                                updateLeaderboard();
                            }
                        }
                    } catch (e) {
                        console.error('Error parsing JSON line:', e);
                    }
                }
            }

        } catch (error) {
            console.error('Error:', error);
            alert('An error occurred while generating the bracket. Please try again.');
            progressContainer.style.display = 'none';
        } finally {
            generateBtn.disabled = false;
            generateBtn.textContent = 'Generate Bracket';
        }
    });

    function renderBracket(data) {
        const tabsContainer = document.getElementById('tabs-container');
        const roundContent = document.getElementById('round-content');
        const statsTableBody = document.querySelector('#stats-table tbody');

        tabsContainer.innerHTML = '';
        roundContent.innerHTML = '';


        // Reset scores when new bracket is generated
        gameScores = {};

        tabsContainer.innerHTML = '';
        roundContent.innerHTML = '';
        statsTableBody.innerHTML = '';

        // Render Tabs and Rounds
        data.rounds.forEach((round, index) => {
            const roundNum = index + 1;
            const btn = document.createElement('button');
            btn.className = `tab-btn ${index === 0 ? 'active' : ''}`;
            btn.textContent = `Round ${roundNum}`;
            btn.onclick = () => showRound(index, data.rounds);
            tabsContainer.appendChild(btn);
        });

        // Show first round by default
        if (data.rounds.length > 0) {
            showRound(0, data.rounds);
        }

        // Render Stats
        data.stats.forEach(p => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${p.name}</td>
                <td>${p.games_played}</td>
                <td>${p.byes_count}</td>
                <td>${p.met_pct}%</td>
                <td>${p.max_inter}</td>
            `;
            statsTableBody.appendChild(row);
        });
    }

    function showRound(index, rounds) {
        const round = rounds[index];
        const roundContent = document.getElementById('round-content');
        const tabs = document.querySelectorAll('.tab-btn');

        // Update active tab
        tabs.forEach((tab, i) => {
            if (i === index) tab.classList.add('active');
            else tab.classList.remove('active');
        });

        // Render content
        let html = `<div class="round-header">Round ${index + 1}</div>`;

        // Tables
        html += '<div class="tables-grid">';
        round.games.forEach((game, i) => {
            const gameId = `${index}-${i}`;
            // Initialize or preserve scores, ensuring playing_byes is set
            if (!gameScores[gameId]) {
                gameScores[gameId] = {
                    t1: '', t2: '',
                    t1Players: game.t1, t2Players: game.t2,
                    playing_byes: game.playing_byes || []
                };
            }
            const scores = gameScores[gameId];

            // Helper to render player name with optional Playing Bye badge
            const renderPlayer = (name) => {
                const isBye = scores.playing_byes.includes(name);
                return `<span>${name}${isBye ? ' <small class="playing-bye-badge">(Bye)</small>' : ''}</span>`;
            };

            html += `
                <div class="table-card">
                    <div class="table-title">Table ${i + 1}</div>
                    <div class="matchup">
                        <div class="team">
                            ${renderPlayer(game.t1[0])}
                            ${renderPlayer(game.t1[1])}
                            <div class="score-input-container">
                                <input type="number" class="score-input" placeholder="Score" 
                                    value="${scores.t1}"
                                    onchange="updateScore('${index}', '${i}', 't1', this.value)">
                            </div>
                        </div>
                        <div class="vs">vs</div>
                        <div class="team">
                            ${renderPlayer(game.t2[0])}
                            ${renderPlayer(game.t2[1])}
                            <div class="score-input-container">
                                <input type="number" class="score-input" placeholder="Score" 
                                    value="${scores.t2}"
                                    onchange="updateScore('${index}', '${i}', 't2', this.value)">
                            </div>
                        </div>
                    </div>
                </div>
            `;
        });
        html += '</div>';

        // Sitting Out
        if (round.sitting_out && round.sitting_out.length > 0) {
            html += `
                <div class="sitting-out-section">
                    <div class="sitting-out-title">Sitting Out</div>
                    <div class="sitting-out-list">
                        ${round.sitting_out.map(name => `<span class="player-tag">${name}</span>`).join('')}
                    </div>
                </div>
            `;
        }

        roundContent.innerHTML = html;
    }

    // Expose updateScore to global scope so inline onchange works
    window.updateScore = function (roundIndex, gameIndex, team, score) {
        const gameId = `${roundIndex}-${gameIndex}`;
        // gameScores[gameId] is already initialized in renderBracket

        gameScores[gameId][team] = score;
        updateLeaderboard();
    };

    function updateLeaderboard() {
        const leaderboardBody = document.querySelector('#leaderboard-table tbody');
        if (!leaderboardBody) return;

        // Calculate stats
        const stats = {};

        // Initialize stats for all participants
        currentParticipants.forEach(name => {
            stats[name] = { wins: 0, diff: 0 };
        });

        Object.values(gameScores).forEach(game => {
            const s1 = parseInt(game.t1);
            const s2 = parseInt(game.t2);

            if (!isNaN(s1) && !isNaN(s2)) {
                let winner = null;
                let loser = null;
                let margin = 0;

                if (s1 > s2) {
                    winner = game.t1Players;
                    loser = game.t2Players;
                    margin = s1 - s2;
                } else if (s2 > s1) {
                    winner = game.t2Players;
                    loser = game.t1Players;
                    margin = s2 - s1;
                }

                if (winner) {
                    winner.forEach(p => {
                        // Skip if this player has a playing bye for this game
                        if (game.playing_byes && game.playing_byes.includes(p)) {
                            return;
                        }

                        if (stats[p]) {
                            stats[p].wins += 1;
                            stats[p].diff += margin;
                        }
                    });
                }
            }
        });

        // Convert to array and sort
        const sortedPlayers = Object.keys(stats).map(name => ({
            name: name,
            wins: stats[name].wins,
            diff: stats[name].diff
        })).sort((a, b) => {
            if (b.wins !== a.wins) return b.wins - a.wins;
            return b.diff - a.diff;
        });

        // Render
        leaderboardBody.innerHTML = sortedPlayers.map((p, i) => `
            <tr>
                <td>${i + 1}</td>
                <td>${p.name}</td>
                <td>${p.wins}</td>
                <td>${p.diff > 0 ? '+' + p.diff : p.diff}</td>
            </tr>
        `).join('');
    }
});
