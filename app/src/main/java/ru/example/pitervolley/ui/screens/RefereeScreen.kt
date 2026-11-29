package ru.example.pitervolley.ui.screens

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Star

import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import ru.example.pitervolley.data.Favorites
import ru.example.pitervolley.data.Game
import ru.example.pitervolley.data.Repo
import ru.example.pitervolley.ui.GameCard
import ru.example.pitervolley.ui.ScreenScaffold

@Composable
fun RefereeScreen(
    key: String,
    onBack: () -> Unit,
    onOpenGame: (Game) -> Unit,
) {
    val entry = Repo.referee(key)
    if (entry == null) {
        ScreenScaffold(title = "Судья", onBack = onBack) { padding ->
            Column(Modifier.padding(padding)) { Text("Судья не найден") }
        }
        return
    }
    val favorites by Favorites.referees.collectAsState()
    val isFavorite = entry.key in favorites

    val upcoming = entry.games.filter { !Repo.isPastGame(it) }
        .sortedWith(compareBy({ it.localDate == null }, { it.localDate }, { it.time }))
    val past = entry.games.filter { Repo.isPastGame(it) }
        .sortedWith(compareByDescending<Game> { it.localDate }.thenByDescending { it.time })
    val divisions = entry.games.map { it.divisionId }.distinct().size

    ScreenScaffold(title = entry.name, subtitle = "Судья", onBack = onBack) { padding ->
        LazyColumn(Modifier.fillMaxSize().padding(padding)) {
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
                ) {
                    Column(Modifier.padding(16.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                Icons.Filled.Person,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary,
                            )
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(entry.name, style = MaterialTheme.typography.titleMedium)
                                Text(
                                    "Судья",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            IconButton(onClick = { Favorites.toggleReferee(entry.key) }) {
                                Icon(
                                    Icons.Filled.Star,
                                    contentDescription = if (isFavorite) "Убрать из избранного" else "В избранное",
                                    tint = if (isFavorite) MaterialTheme.colorScheme.primary
                                    else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.45f),
                                )
                            }
                        }
                        Spacer(Modifier.height(8.dp))
                        Text(
                            "${entry.games.size} " +
                                ru.example.pitervolley.data.plural(entry.games.size, "игра", "игры", "игр") + " · " +
                                "$divisions " +
                                ru.example.pitervolley.data.plural(divisions, "дивизион", "дивизиона", "дивизионов"),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }

            item { RuSectionTitle("Ближайшие") }
            if (upcoming.isEmpty()) {
                item { EmptyHint("Ближайших игр нет") }
            } else {
                items(upcoming.size) { index ->
                    val game = upcoming[index]
                    GameCard(game, onClick = { onOpenGame(game) }, showDivision = true)
                }
            }

            item { RuSectionTitle("Прошедшие") }
            if (past.isEmpty()) {
                item { EmptyHint("Прошедших игр нет") }
            } else {
                items(past.size) { index ->
                    val game = past[index]
                    GameCard(game, onClick = { onOpenGame(game) }, showDivision = true)
                }
            }
            item { Spacer(Modifier.height(16.dp)) }
        }
    }
}

@Composable
private fun RuSectionTitle(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.titleSmall,
        modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
    )
}

@Composable
private fun EmptyHint(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(horizontal = 16.dp),
    )
}
