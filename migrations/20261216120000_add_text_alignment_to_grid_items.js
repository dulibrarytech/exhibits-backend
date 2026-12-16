exports.up = function (knex) {
    return knex.schema.alterTable('tbl_grid_items', table => {
        table.string('text_alignment');
    });
};

exports.down = function (knex) {
    return knex.schema.alterTable('tbl_grid_items', table => {
        table.dropColumn('text_alignment');
    });
};
